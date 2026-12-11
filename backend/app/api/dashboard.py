from fastapi import APIRouter, Depends

from app.core.security import CurrentUser, get_current_user
from app.repositories.events_repo import list_events
from app.repositories.instruments_repo import list_instruments
from app.repositories.meta_repo import get_dataset_stats
from app.repositories.replay_repo import list_replay_sessions
from app.services.replay import _paise_to_inr

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(user: CurrentUser = Depends(get_current_user)) -> dict:
    stats = get_dataset_stats()
    instruments = list_instruments(include_inactive=False)
    recent_events = list_events(editorial_status="published", sort="date_desc", limit=5)["items"]
    user_sessions_page = list_replay_sessions(user_id=user.uid, limit=50)
    user_sessions = user_sessions_page["items"]

    recent_sessions = [
        {
            "id": s["id"],
            "symbol": s["symbol"],
            "start_date": s["start_date"],
            "current_visible_date": s["current_visible_date"],
            "status": s["status"],
            "completed_trades": int(s.get("completed_trades", 0)),
            "starting_capital": _paise_to_inr(int(s["starting_capital_paise"])),
            "cash": _paise_to_inr(int(s["cash_paise"])),
            "updated_at": s["updated_at"],
        }
        for s in user_sessions[:5]
    ]

    inst_coverage = [
        {
            "symbol": inst["symbol"],
            "name": inst["name"],
            "instrument_type": inst["instrument_type"],
            "first_date": inst.get("first_date"),
            "last_date": inst.get("last_date"),
            "row_count": int(inst.get("row_count", 0)),
        }
        for inst in instruments
    ]
    instruments_with_data = sum(1 for i in inst_coverage if i["row_count"] > 0)

    return {
        "total_published_events": int(stats.get("published_event_count", 0)),
        "supported_instruments": len(inst_coverage),
        "price_row_count": int(stats.get("total_price_rows", 0)),
        "dataset_as_of_date": stats.get("as_of_date"),
        "user_saved_sessions_count": len(user_sessions),
        "recent_sessions": recent_sessions,
        "recent_published_events": [
            {
                "id": e["id"],
                "title": e["title"],
                "category": e["category"],
                "event_date": e["event_date"],
                "anchor_trading_date": e["anchor_trading_date"],
            }
            for e in recent_events
        ],
        "instruments": inst_coverage,
        "coverage_summary": {
            "instruments_with_data": instruments_with_data,
            "total_instruments": len(inst_coverage),
        },
        "disclaimer": (
            "Educational simulator only. Not a live trading terminal, brokerage, or investment "
            "advisory tool. Historical association does not establish causation."
        ),
    }
