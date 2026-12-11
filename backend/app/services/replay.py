import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from google.cloud import firestore

from app.core.errors import AppError
from app.core.quota import quota_tracker
from app.core.security import get_firestore_client
from app.repositories.events_repo import get_event_doc
from app.repositories.instruments_repo import get_instrument, normalize_symbol
from app.repositories.meta_repo import update_dataset_stats
from app.repositories.replay_repo import (
    find_order_by_idempotency,
    get_replay_session,
    list_session_equity_points,
    list_session_orders,
)
from app.services.market_data import get_price_rows

INITIAL_LOOKBACK_SESSIONS = 60
GROSS_PNL_NOTE = "Gross, before brokerage, taxes and statutory charges."


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_paise(amount: float) -> int:
    return int((Decimal(str(amount)) * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _paise_to_inr(paise: int) -> float:
    return float((Decimal(paise) / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _row_close_paise(row: Dict[str, Any]) -> int:
    return _to_paise(float(row["c"]))


def _row_open_paise(row: Dict[str, Any]) -> int:
    return _to_paise(float(row["o"]))


def _format_order(o: Dict[str, Any]) -> Dict[str, Any]:
    exec_paise = o.get("execution_price_paise")
    real_paise = o.get("realised_pnl_paise")
    return {
        "id": o["id"],
        "session_id": o["session_id"],
        "symbol": o["symbol"],
        "side": o["side"],
        "quantity": int(o["quantity"]),
        "idempotency_key": o["idempotency_key"],
        "submitted_visible_date": o["submitted_visible_date"],
        "executed_date": o.get("executed_date"),
        "execution_price": _paise_to_inr(int(exec_paise)) if exec_paise is not None else None,
        "status": o["status"],
        "rejection_reason": o.get("rejection_reason"),
        "realised_pnl": _paise_to_inr(int(real_paise)) if real_paise is not None else None,
        "created_at": o["created_at"],
    }


def _format_equity_point(p: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "date": p["date"],
        "equity": _paise_to_inr(int(p["equity_paise"])),
        "cash": _paise_to_inr(int(p["cash_paise"])),
        "holdings_value": _paise_to_inr(int(p["holdings_value_paise"])),
        "drawdown_pct": round(float(p.get("drawdown_pct", 0.0)), 4),
    }


def _compute_benchmark_return_up_to(
    benchmark_symbol: str, start_date: str, visible_date: str
) -> Optional[float]:
    rows, _ = get_price_rows(benchmark_symbol, start_date=start_date, end_date=visible_date)
    if len(rows) < 2:
        return 0.0 if len(rows) == 1 else None
    first_c = float(rows[0]["c"])
    last_c = float(rows[-1]["c"])
    if first_c <= 0:
        return None
    return round(((last_c / first_c) - 1.0) * 100.0, 2)


def _build_portfolio_summary(
    session: Dict[str, Any], latest_close_paise: int
) -> Dict[str, Any]:
    starting_paise = int(session["starting_capital_paise"])
    cash_paise = int(session["cash_paise"])
    held_qty = int(session["held_qty"])
    avg_entry_paise = int(session["avg_entry_paise"])
    holdings_value_paise = held_qty * latest_close_paise
    total_equity_paise = cash_paise + holdings_value_paise
    unrealised_pnl_paise = (
        held_qty * (latest_close_paise - avg_entry_paise) if held_qty > 0 else 0
    )
    gross_pnl_paise = total_equity_paise - starting_paise
    gross_return_pct = (
        round((gross_pnl_paise / starting_paise) * 100.0, 2) if starting_paise > 0 else 0.0
    )

    bench_ret_pct = _compute_benchmark_return_up_to(
        str(session["benchmark_symbol"]),
        str(session["start_date"]),
        str(session["current_visible_date"]),
    )
    diff_pp = (
        round(gross_return_pct - bench_ret_pct, 2)
        if bench_ret_pct is not None
        else None
    )

    return {
        "starting_capital": _paise_to_inr(starting_paise),
        "cash": _paise_to_inr(cash_paise),
        "held_qty": held_qty,
        "avg_entry_price": _paise_to_inr(avg_entry_paise),
        "latest_visible_close": _paise_to_inr(latest_close_paise),
        "holdings_value": _paise_to_inr(holdings_value_paise),
        "unrealised_pnl": _paise_to_inr(unrealised_pnl_paise),
        "realised_pnl": _paise_to_inr(int(session.get("realised_pnl_paise", 0))),
        "total_equity": _paise_to_inr(total_equity_paise),
        "gross_pnl": _paise_to_inr(gross_pnl_paise),
        "gross_return_pct": gross_return_pct,
        "max_drawdown_pct": round(float(session.get("max_drawdown_pct", 0.0)), 2),
        "completed_trades": int(session.get("completed_trades", 0)),
        "benchmark_symbol": session["benchmark_symbol"],
        "benchmark_return_pct": bench_ret_pct,
        "difference_pp": diff_pp,
        "pnl_disclosure": GROSS_PNL_NOTE,
    }


def _sanitize_visible_candles(
    rows: List[Dict[str, Any]], current_visible_date: str
) -> List[Dict[str, Any]]:
    """Hard server-side enforcement: never return any candle after current_visible_date."""
    bounded = [r for r in rows if str(r["d"]) <= current_visible_date]
    # Show up to INITIAL_LOOKBACK_SESSIONS before start plus all progressed sessions
    return [
        {
            "d": str(r["d"]),
            "o": float(r["o"]),
            "h": float(r["h"]),
            "l": float(r["l"]),
            "c": float(r["c"]),
            "v": int(r["v"]),
        }
        for r in bounded
    ]


def get_replay_range(symbol: str) -> Dict[str, Any]:
    norm_sym = normalize_symbol(symbol)
    inst = get_instrument(norm_sym)
    if not inst or not inst.get("is_active", True):
        raise AppError("NOT_FOUND", f"Instrument '{norm_sym}' not found.", status_code=404)
    return {
        "symbol": inst["symbol"],
        "name": inst["name"],
        "earliest_start_date": inst.get("first_date"),
        "latest_end_date": inst.get("last_date"),
        "row_count": int(inst.get("row_count", 0)),
    }


def create_replay_session(
    *,
    user_id: str,
    symbol: str,
    start_date: str,
    benchmark_symbol: str,
    event_id: Optional[str],
    starting_capital: float,
) -> Dict[str, Any]:
    norm_sym = normalize_symbol(symbol)
    norm_bench = normalize_symbol(benchmark_symbol)
    inst = get_instrument(norm_sym)
    if not inst or not inst.get("is_active", True):
        raise AppError("NOT_FOUND", f"Instrument '{norm_sym}' not found.", status_code=404)
    bench_inst = get_instrument(norm_bench)
    if not bench_inst or not bench_inst.get("is_active", True):
        raise AppError("NOT_FOUND", f"Benchmark '{norm_bench}' not found.", status_code=404)

    if event_id:
        evt = get_event_doc(event_id)
        if not evt or evt.get("editorial_status") != "published":
            raise AppError("NOT_FOUND", "Referenced published event not found.", status_code=404)

    all_rows, _ = get_price_rows(norm_sym)
    if not all_rows:
        raise AppError(
            "INSUFFICIENT_DATA",
            f"No imported historical price data for {norm_sym}.",
            status_code=422,
        )

    start_idx: Optional[int] = None
    for i, r in enumerate(all_rows):
        if str(r["d"]) >= start_date:
            start_idx = i
            break
    if start_idx is None:
        raise AppError(
            "INVALID_START_DATE",
            f"No trading sessions exist on or after {start_date} for {norm_sym}.",
            status_code=422,
        )

    actual_start = str(all_rows[start_idx]["d"])
    snapped_notice = (
        f"Start date snapped forward from {start_date} (non-trading day) to {actual_start}."
        if actual_start != start_date
        else None
    )

    session_id = f"rep_{uuid.uuid4().hex[:12]}"
    starting_paise = _to_paise(starting_capital)
    now = _now_iso()

    session_doc = {
        "id": session_id,
        "user_id": user_id,
        "symbol": norm_sym,
        "benchmark_symbol": norm_bench,
        "event_id": event_id,
        "start_date": actual_start,
        "current_visible_date": actual_start,
        "end_date": None,
        "status": "active",
        "version": 1,
        "starting_capital_paise": starting_paise,
        "cash_paise": starting_paise,
        "held_qty": 0,
        "avg_entry_paise": 0,
        "realised_pnl_paise": 0,
        "completed_trades": 0,
        "max_drawdown_pct": 0.0,
        "peak_equity_paise": starting_paise,
        "pending_order_id": None,
        "created_at": now,
        "updated_at": now,
    }

    position_doc = {
        "id": session_id,
        "session_id": session_id,
        "user_id": user_id,
        "symbol": norm_sym,
        "quantity": 0,
        "avg_entry_paise": 0,
        "updated_at": now,
    }

    eq_doc = {
        "id": f"{session_id}_{actual_start}",
        "session_id": session_id,
        "user_id": user_id,
        "date": actual_start,
        "equity_paise": starting_paise,
        "cash_paise": starting_paise,
        "holdings_value_paise": 0,
        "drawdown_pct": 0.0,
        "created_at": now,
    }

    db = get_firestore_client()
    batch = db.batch()
    batch.set(db.collection("replay_sessions").document(session_id), session_doc)
    batch.set(db.collection("replay_positions").document(session_id), position_doc)
    batch.set(db.collection("replay_equity_points").document(eq_doc["id"]), eq_doc)
    batch.commit()
    quota_tracker.record_write(3)
    update_dataset_stats(replay_sessions_delta=1)

    state = get_replay_session_state(session_id=session_id, user_id=user_id)
    state["snapped_start_date_notice"] = snapped_notice
    return state


def get_replay_session_state(*, session_id: str, user_id: str) -> Dict[str, Any]:
    session = get_replay_session(session_id, user_id)
    symbol = str(session["symbol"])
    visible_date = str(session["current_visible_date"])
    start_date = str(session["start_date"])

    all_rows, _ = get_price_rows(symbol)
    visible_all = [r for r in all_rows if str(r["d"]) <= visible_date]
    if not visible_all:
        raise AppError("INSUFFICIENT_DATA", "No visible candles found for session.", status_code=422)

    # Include up to 60 lookback sessions before start_date + all progressed sessions since start_date
    start_pos = 0
    for i, r in enumerate(visible_all):
        if str(r["d"]) >= start_date:
            start_pos = i
            break
    slice_start = max(0, start_pos - INITIAL_LOOKBACK_SESSIONS)
    candles = _sanitize_visible_candles(visible_all[slice_start:], visible_date)

    has_next_session = any(str(r["d"]) > visible_date for r in all_rows)
    latest_close_paise = _row_close_paise(visible_all[-1])

    orders = [_format_order(o) for o in list_session_orders(session_id)]
    eq_points = [
        _format_equity_point(p) for p in list_session_equity_points(session_id, visible_date)
    ]
    portfolio = _build_portfolio_summary(session, latest_close_paise)

    return {
        "session": {
            "id": session["id"],
            "symbol": session["symbol"],
            "benchmark_symbol": session["benchmark_symbol"],
            "event_id": session.get("event_id"),
            "start_date": session["start_date"],
            "current_visible_date": visible_date,
            "end_date": session.get("end_date"),
            "status": session["status"],
            "version": int(session["version"]),
            "pending_order_id": session.get("pending_order_id"),
            "has_next_session": has_next_session,
            "created_at": session["created_at"],
            "updated_at": session["updated_at"],
        },
        "portfolio": portfolio,
        "visible_candles": candles,
        "orders": orders,
        "equity_curve": eq_points,
        "execution_rule": "MVP allows one pending order per session. Orders execute at the next trading session's OPEN.",
        "disclaimer": "Educational simulator only. " + GROSS_PNL_NOTE,
    }


def submit_replay_order(
    *,
    session_id: str,
    user_id: str,
    side: str,
    quantity: int,
    idempotency_key: str,
) -> Dict[str, Any]:
    if not idempotency_key or len(idempotency_key) > 128:
        raise AppError(
            "IDEMPOTENCY_KEY_REQUIRED",
            "Idempotency-Key header (1-128 chars) is required.",
            status_code=400,
        )

    session = get_replay_session(session_id, user_id)

    # Idempotent retry check
    existing = find_order_by_idempotency(session_id, idempotency_key)
    if existing:
        return _format_order(existing)

    if session["status"] != "active":
        raise AppError(
            "SESSION_NOT_ACTIVE",
            "Cannot submit orders on a completed or abandoned replay session.",
            status_code=422,
        )

    # Ensure there is a next trading session (cannot submit order on last bar of data)
    all_rows, _ = get_price_rows(str(session["symbol"]))
    visible_date = str(session["current_visible_date"])
    if not any(str(r["d"]) > visible_date for r in all_rows):
        raise AppError(
            "END_OF_DATA",
            "No future trading session exists after the current visible date to execute an order.",
            status_code=422,
        )

    db = get_firestore_client()
    sess_ref = db.collection("replay_sessions").document(session_id)
    order_id = f"ord_{uuid.uuid4().hex[:12]}"
    order_ref = db.collection("replay_orders").document(order_id)
    transaction = db.transaction()

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        snap = sess_ref.get(transaction=txn)
        quota_tracker.record_read()
        cur = snap.to_dict() or {}
        if cur.get("status") != "active":
            raise AppError("SESSION_NOT_ACTIVE", "Session is no longer active.", status_code=422)
        if cur.get("pending_order_id"):
            raise AppError(
                "PENDING_ORDER_EXISTS",
                "Only one pending order is allowed per session until the next advance.",
                status_code=409,
            )
        held_qty = int(cur.get("held_qty", 0))
        if side == "SELL" and quantity > held_qty:
            raise AppError(
                "INSUFFICIENT_HOLDINGS",
                f"Cannot sell {quantity} shares; currently holding {held_qty}.",
                status_code=422,
            )

        now = _now_iso()
        order_doc = {
            "id": order_id,
            "session_id": session_id,
            "user_id": user_id,
            "symbol": cur["symbol"],
            "side": side,
            "quantity": int(quantity),
            "idempotency_key": idempotency_key,
            "submitted_visible_date": cur["current_visible_date"],
            "executed_date": None,
            "execution_price_paise": None,
            "status": "pending",
            "rejection_reason": None,
            "realised_pnl_paise": None,
            "created_at": now,
            "updated_at": now,
        }
        txn.set(order_ref, order_doc)
        txn.update(
            sess_ref,
            {
                "pending_order_id": order_id,
                "version": int(cur["version"]) + 1,
                "updated_at": now,
            },
        )
        quota_tracker.record_write(2)
        return order_doc

    created = _txn(transaction)
    return _format_order(created)


def advance_replay_session(
    *,
    session_id: str,
    user_id: str,
    expected_version: Optional[int] = None,
) -> Dict[str, Any]:
    session_pre = get_replay_session(session_id, user_id)
    if session_pre["status"] != "active":
        raise AppError("SESSION_NOT_ACTIVE", "Replay session is already finished.", status_code=422)

    all_rows, _ = get_price_rows(str(session_pre["symbol"]))
    db = get_firestore_client()
    sess_ref = db.collection("replay_sessions").document(session_id)
    pos_ref = db.collection("replay_positions").document(session_id)
    transaction = db.transaction()

    executed_order_doc: Optional[Dict[str, Any]] = None
    next_candle_out: Optional[Dict[str, Any]] = None
    has_next_after = False

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        nonlocal executed_order_doc, next_candle_out, has_next_after
        snap = sess_ref.get(transaction=txn)
        quota_tracker.record_read()
        cur = snap.to_dict() or {}
        if cur.get("user_id") != user_id:
            raise AppError("NOT_FOUND", "Replay session not found.", status_code=404)
        if cur.get("status") != "active":
            raise AppError("SESSION_NOT_ACTIVE", "Replay session is already finished.", status_code=422)
        if expected_version is not None and int(cur["version"]) != expected_version:
            raise AppError(
                "VERSION_CONFLICT",
                "Session state changed concurrently; refresh before advancing.",
                status_code=409,
                details={"current_version": int(cur["version"])},
            )

        cur_date = str(cur["current_visible_date"])
        next_idx: Optional[int] = None
        for i, r in enumerate(all_rows):
            if str(r["d"]) > cur_date:
                next_idx = i
                break
        if next_idx is None:
            # Mark completed at current date when no next trading day exists
            now = _now_iso()
            txn.update(
                sess_ref,
                {
                    "status": "completed",
                    "end_date": cur_date,
                    "version": int(cur["version"]) + 1,
                    "updated_at": now,
                },
            )
            quota_tracker.record_write()
            raise AppError(
                "END_OF_DATA",
                "Reached the end of imported historical data for this instrument.",
                status_code=422,
            )

        next_row = all_rows[next_idx]
        next_date = str(next_row["d"])
        has_next_after = next_idx < len(all_rows) - 1
        next_open_paise = _row_open_paise(next_row)
        next_close_paise = _row_close_paise(next_row)

        cash_paise = int(cur["cash_paise"])
        held_qty = int(cur["held_qty"])
        avg_entry_paise = int(cur["avg_entry_paise"])
        realised_pnl_paise = int(cur.get("realised_pnl_paise", 0))
        completed_trades = int(cur.get("completed_trades", 0))

        pending_id = cur.get("pending_order_id")
        now = _now_iso()
        position_changed = False

        if pending_id:
            ord_ref = db.collection("replay_orders").document(pending_id)
            ord_snap = ord_ref.get(transaction=txn)
            quota_tracker.record_read()
            if ord_snap.exists:
                ord_data = ord_snap.to_dict() or {}
                qty = int(ord_data["quantity"])
                side = ord_data["side"]
                if side == "BUY":
                    cost_paise = qty * next_open_paise
                    if cash_paise >= cost_paise:
                        total_cost = (held_qty * avg_entry_paise) + cost_paise
                        new_qty = held_qty + qty
                        avg_entry_paise = total_cost // new_qty
                        held_qty = new_qty
                        cash_paise -= cost_paise
                        position_changed = True
                        ord_updates = {
                            "status": "executed",
                            "executed_date": next_date,
                            "execution_price_paise": next_open_paise,
                            "updated_at": now,
                        }
                    else:
                        ord_updates = {
                            "status": "rejected",
                            "executed_date": next_date,
                            "execution_price_paise": next_open_paise,
                            "rejection_reason": "Insufficient cash at next session open.",
                            "updated_at": now,
                        }
                else:  # SELL
                    if qty <= held_qty:
                        proceeds_paise = qty * next_open_paise
                        trade_pnl = qty * (next_open_paise - avg_entry_paise)
                        cash_paise += proceeds_paise
                        realised_pnl_paise += trade_pnl
                        completed_trades += 1
                        held_qty -= qty
                        if held_qty == 0:
                            avg_entry_paise = 0
                        position_changed = True
                        ord_updates = {
                            "status": "executed",
                            "executed_date": next_date,
                            "execution_price_paise": next_open_paise,
                            "realised_pnl_paise": trade_pnl,
                            "updated_at": now,
                        }
                    else:
                        ord_updates = {
                            "status": "rejected",
                            "executed_date": next_date,
                            "execution_price_paise": next_open_paise,
                            "rejection_reason": "Insufficient shares held at execution.",
                            "updated_at": now,
                        }
                txn.update(ord_ref, ord_updates)
                quota_tracker.record_write()
                executed_order_doc = {**ord_data, **ord_updates, "id": pending_id}

        holdings_value_paise = held_qty * next_close_paise
        total_equity_paise = cash_paise + holdings_value_paise
        peak_paise = max(int(cur["peak_equity_paise"]), total_equity_paise)
        dd_pct = (
            round(((peak_paise - total_equity_paise) / peak_paise) * 100.0, 4)
            if peak_paise > 0
            else 0.0
        )
        max_dd = max(float(cur.get("max_drawdown_pct", 0.0)), dd_pct)
        new_status = "completed" if not has_next_after else "active"
        new_end_date = next_date if new_status == "completed" else None

        sess_updates = {
            "current_visible_date": next_date,
            "status": new_status,
            "end_date": new_end_date,
            "version": int(cur["version"]) + 1,
            "cash_paise": cash_paise,
            "held_qty": held_qty,
            "avg_entry_paise": avg_entry_paise,
            "realised_pnl_paise": realised_pnl_paise,
            "completed_trades": completed_trades,
            "peak_equity_paise": peak_paise,
            "max_drawdown_pct": max_dd,
            "pending_order_id": None,
            "updated_at": now,
        }
        txn.update(sess_ref, sess_updates)
        quota_tracker.record_write()

        if position_changed:
            txn.update(
                pos_ref,
                {
                    "quantity": held_qty,
                    "avg_entry_paise": avg_entry_paise,
                    "updated_at": now,
                },
            )
            quota_tracker.record_write()

        eq_id = f"{session_id}_{next_date}"
        eq_doc = {
            "id": eq_id,
            "session_id": session_id,
            "user_id": user_id,
            "date": next_date,
            "equity_paise": total_equity_paise,
            "cash_paise": cash_paise,
            "holdings_value_paise": holdings_value_paise,
            "drawdown_pct": dd_pct,
            "created_at": now,
        }
        txn.set(db.collection("replay_equity_points").document(eq_id), eq_doc)
        quota_tracker.record_write()

        next_candle_out = {
            "d": next_date,
            "o": float(next_row["o"]),
            "h": float(next_row["h"]),
            "l": float(next_row["l"]),
            "c": float(next_row["c"]),
            "v": int(next_row["v"]),
        }
        return {**cur, **sess_updates, "id": session_id}, eq_doc, next_close_paise

    updated_sess, eq_doc, latest_close_paise = _txn(transaction)
    portfolio = _build_portfolio_summary(updated_sess, latest_close_paise)

    return {
        "session": {
            "id": updated_sess["id"],
            "symbol": updated_sess["symbol"],
            "benchmark_symbol": updated_sess["benchmark_symbol"],
            "event_id": updated_sess.get("event_id"),
            "start_date": updated_sess["start_date"],
            "current_visible_date": updated_sess["current_visible_date"],
            "end_date": updated_sess.get("end_date"),
            "status": updated_sess["status"],
            "version": int(updated_sess["version"]),
            "pending_order_id": None,
            "has_next_session": has_next_after,
        },
        "new_candle": next_candle_out,
        "new_equity_point": _format_equity_point(eq_doc),
        "executed_order": _format_order(executed_order_doc) if executed_order_doc else None,
        "portfolio": portfolio,
    }


def finish_replay_session(*, session_id: str, user_id: str) -> Dict[str, Any]:
    session = get_replay_session(session_id, user_id)
    if session["status"] != "completed":
        db = get_firestore_client()
        ref = db.collection("replay_sessions").document(session_id)
        now = _now_iso()
        ref.update(
            {
                "status": "completed",
                "end_date": session["current_visible_date"],
                "pending_order_id": None,
                "version": int(session["version"]) + 1,
                "updated_at": now,
            }
        )
        quota_tracker.record_write()
    return get_replay_summary(session_id=session_id, user_id=user_id)


def get_replay_summary(*, session_id: str, user_id: str) -> Dict[str, Any]:
    session = get_replay_session(session_id, user_id)
    if session["status"] != "completed":
        # Strictly prevent peeking at summary before session completion
        raise AppError(
            "SESSION_NOT_COMPLETED",
            "Session summary is only available after the replay session is completed.",
            status_code=409,
        )

    visible_date = str(session["current_visible_date"])
    rows, _ = get_price_rows(str(session["symbol"]), end_date=visible_date)
    latest_close_paise = _row_close_paise(rows[-1])
    portfolio = _build_portfolio_summary(session, latest_close_paise)
    orders = [_format_order(o) for o in list_session_orders(session_id)]
    eq_points = [
        _format_equity_point(p) for p in list_session_equity_points(session_id, visible_date)
    ]

    return {
        "session_id": session["id"],
        "symbol": session["symbol"],
        "benchmark_symbol": session["benchmark_symbol"],
        "event_id": session.get("event_id"),
        "start_date": session["start_date"],
        "end_date": session.get("end_date") or visible_date,
        "status": session["status"],
        "portfolio": portfolio,
        "equity_curve": eq_points,
        "orders": orders,
        "disclaimer": "Educational simulator only. " + GROSS_PNL_NOTE,
    }
