from typing import Optional

from fastapi import APIRouter, Depends, Header, Query

from app.core.security import (
    CurrentUser,
    enforce_replay_advance_rate_limit,
    enforce_write_rate_limit,
    get_current_user,
)
from app.models.replay import (
    ReplayAdvanceRequest,
    ReplayOrderCreateRequest,
    ReplaySessionCreateRequest,
)
from app.repositories.replay_repo import list_replay_sessions
from app.services.replay import (
    _paise_to_inr,
    advance_replay_session,
    create_replay_session,
    finish_replay_session,
    get_replay_session_state,
    get_replay_summary,
    submit_replay_order,
)

router = APIRouter(prefix="/api/replay", tags=["replay"])


@router.post("/sessions")
def create_session(
    payload: ReplaySessionCreateRequest,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> dict:
    return create_replay_session(
        user_id=user.uid,
        symbol=payload.symbol,
        start_date=payload.start_date,
        benchmark_symbol=payload.benchmark_symbol,
        event_id=payload.event_id,
        starting_capital=payload.starting_capital,
    )


@router.get("/sessions")
def list_sessions(
    limit: int = Query(default=20, ge=1, le=50),
    cursor: Optional[str] = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    res = list_replay_sessions(user_id=user.uid, limit=limit, cursor=cursor)
    formatted = [
        {
            "id": s["id"],
            "symbol": s["symbol"],
            "benchmark_symbol": s["benchmark_symbol"],
            "event_id": s.get("event_id"),
            "start_date": s["start_date"],
            "current_visible_date": s["current_visible_date"],
            "end_date": s.get("end_date"),
            "status": s["status"],
            "version": int(s["version"]),
            "starting_capital": _paise_to_inr(int(s["starting_capital_paise"])),
            "cash": _paise_to_inr(int(s["cash_paise"])),
            "held_qty": int(s["held_qty"]),
            "completed_trades": int(s.get("completed_trades", 0)),
            "max_drawdown_pct": round(float(s.get("max_drawdown_pct", 0.0)), 2),
            "created_at": s["created_at"],
            "updated_at": s["updated_at"],
        }
        for s in res["items"]
    ]
    return {"items": formatted, "next_cursor": res["next_cursor"]}


@router.get("/sessions/{session_id}")
def get_session(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    return get_replay_session_state(session_id=session_id, user_id=user.uid)


@router.post("/sessions/{session_id}/orders")
def create_order(
    session_id: str,
    payload: ReplayOrderCreateRequest,
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> dict:
    return submit_replay_order(
        session_id=session_id,
        user_id=user.uid,
        side=payload.side,
        quantity=payload.quantity,
        idempotency_key=idempotency_key.strip(),
    )


@router.post("/sessions/{session_id}/advance")
def advance_session(
    session_id: str,
    payload: ReplayAdvanceRequest = ReplayAdvanceRequest(),
    user: CurrentUser = Depends(enforce_replay_advance_rate_limit),
) -> dict:
    return advance_replay_session(
        session_id=session_id,
        user_id=user.uid,
        expected_version=payload.expected_version,
    )


@router.post("/sessions/{session_id}/finish")
def finish_session(
    session_id: str,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> dict:
    return finish_replay_session(session_id=session_id, user_id=user.uid)


@router.get("/sessions/{session_id}/summary")
def get_summary(
    session_id: str,
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    return get_replay_summary(session_id=session_id, user_id=user.uid)
