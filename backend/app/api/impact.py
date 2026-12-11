from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query

from app.core.errors import AppError
from app.core.security import CurrentUser, get_current_user
from app.repositories.events_repo import (
    get_event_doc,
    list_published_events_in_anchor_range,
)
from app.repositories.instruments_repo import get_instrument, normalize_symbol
from app.repositories.meta_repo import get_dataset_stats
from app.services.analytics import compute_event_impact
from app.services.market_data import get_price_rows

router = APIRouter(prefix="/api/impact", tags=["impact"])


@router.get("")
def get_event_impact(
    event_id: str = Query(..., min_length=1),
    symbol: str = Query(..., min_length=1, max_length=32),
    benchmark: str = Query(default="NIFTY 50", min_length=1, max_length=32),
    window: int = Query(default=20),
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    if window not in (5, 10, 20):
        raise AppError("VALIDATION_ERROR", "window must be 5, 10, or 20.", status_code=422)
    evt = get_event_doc(event_id)
    if not evt:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)
    if evt.get("editorial_status") != "published" and user.role != "admin":
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)

    norm_sym = normalize_symbol(symbol)
    norm_bench = normalize_symbol(benchmark)

    stock_inst = get_instrument(norm_sym)
    if not stock_inst or (not stock_inst.get("is_active", True) and user.role != "admin"):
        raise AppError("NOT_FOUND", f"Instrument '{norm_sym}' not found.", status_code=404)

    bench_inst = get_instrument(norm_bench)
    if not bench_inst or (not bench_inst.get("is_active", True) and user.role != "admin"):
        raise AppError("NOT_FOUND", f"Benchmark '{norm_bench}' not found.", status_code=404)

    anchor_date = str(evt["anchor_trading_date"])
    anchor_dt = date.fromisoformat(anchor_date)
    # Load generous calendar span so 20+ prior sessions and post window are covered in 1-3 bucket reads
    lookback_days = max(60, window * 3 + 35)
    lookahead_days = max(45, window * 3 + 15)
    start_bound = (anchor_dt - timedelta(days=lookback_days)).isoformat()
    end_bound = (anchor_dt + timedelta(days=lookahead_days)).isoformat()

    stock_rows, stock_basis = get_price_rows(norm_sym, start_date=start_bound, end_date=end_bound)
    bench_rows, _ = get_price_rows(norm_bench, start_date=start_bound, end_date=end_bound)

    if not stock_rows:
        raise AppError(
            "INSUFFICIENT_DATA",
            f"No imported price series covers {norm_sym} around {anchor_date}.",
            status_code=422,
        )
    if not bench_rows:
        raise AppError(
            "INSUFFICIENT_BENCHMARK_DATA",
            f"Benchmark '{norm_bench}' has no imported price data covering this window.",
            status_code=422,
        )

    # Check overlapping published events inside preliminary range, then refine to actual window dates
    try:
        analysis = compute_event_impact(
            stock_symbol=norm_sym,
            benchmark_symbol=norm_bench,
            anchor_trading_date=anchor_date,
            window=window,
            stock_rows=stock_rows,
            benchmark_rows=bench_rows,
            overlapping_events_count=0,
        )
    except ValueError as exc:
        raise AppError("INSUFFICIENT_DATA", str(exc), status_code=422)

    win_dates = analysis["series"]["dates"]
    w_start = win_dates[0]
    w_end = win_dates[-1]

    # Validate benchmark covers window (especially important for sector indices)
    bench_dates = {str(r["d"]) for r in bench_rows}
    if not any(d in bench_dates for d in win_dates):
        raise AppError(
            "INSUFFICIENT_BENCHMARK_DATA",
            f"Benchmark '{norm_bench}' has no overlapping sessions for {w_start} to {w_end}.",
            status_code=422,
        )

    overlaps_raw = list_published_events_in_anchor_range(
        w_start, w_end, exclude_event_id=evt["id"]
    )
    overlapping_events = [
        {
            "id": o["id"],
            "title": o["title"],
            "category": o["category"],
            "event_date": o["event_date"],
            "anchor_trading_date": o["anchor_trading_date"],
        }
        for o in overlaps_raw
    ]

    if overlapping_events:
        analysis = compute_event_impact(
            stock_symbol=norm_sym,
            benchmark_symbol=norm_bench,
            anchor_trading_date=anchor_date,
            window=window,
            stock_rows=stock_rows,
            benchmark_rows=bench_rows,
            overlapping_events_count=len(overlapping_events),
        )

    stats = get_dataset_stats()

    return {
        "event": {
            "id": evt["id"],
            "title": evt["title"],
            "category": evt["category"],
            "event_date": evt["event_date"],
            "anchor_trading_date": evt["anchor_trading_date"],
            "effective_anchor_date": analysis["effective_anchor_date"],
            "source_name": evt["source_name"],
            "source_url": evt["source_url"],
        },
        "stock": {"symbol": stock_inst["symbol"], "name": stock_inst["name"]},
        "benchmark": {"symbol": bench_inst["symbol"], "name": bench_inst["name"]},
        "window": window,
        "truncated_window": analysis["truncated_window"],
        "pre_sessions_count": analysis["pre_sessions_count"],
        "post_sessions_count": analysis["post_sessions_count"],
        "series": analysis["series"],
        "metrics": analysis["metrics"],
        "missing_data_count": analysis["missing_data_count"],
        "excluded_paired_observations": analysis["excluded_paired_observations"],
        "overlapping_events": overlapping_events,
        "source_name": evt["source_name"],
        "source_url": evt["source_url"],
        "data_as_of": stats.get("as_of_date") or stock_inst.get("last_date"),
        "adjustment_basis": stock_basis,
        "price_field_used": analysis["price_field_used"],
        "methodology_note": (
            f"Day 0 is {analysis['effective_anchor_date']} (NSE session). Abnormal returns are "
            f"stock minus {norm_bench} on paired trading dates; CAR is market-adjusted CAR."
        ),
        "disclaimer": "Historical association does not establish causation.",
        "insights": analysis["insights"],
    }
