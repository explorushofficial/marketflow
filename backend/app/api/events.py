from typing import Optional

from fastapi import APIRouter, Depends, Query

from app.core.errors import AppError
from app.core.security import CurrentUser, get_current_user
from app.models.events import EventCategory, EventOut
from app.repositories.events_repo import get_event_doc, list_events
from app.repositories.instruments_repo import get_instrument

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get("")
def list_published_events(
    q: Optional[str] = Query(default=None, max_length=120),
    category: Optional[EventCategory] = Query(default=None),
    from_date: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    to_date: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    sort: str = Query(default="date_desc", pattern=r"^(date_desc|date_asc)$"),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: Optional[str] = Query(default=None),
    _user: CurrentUser = Depends(get_current_user),
) -> dict:
    res = list_events(
        editorial_status="published",
        category=category,
        from_date=from_date,
        to_date=to_date,
        q=q,
        sort=sort,
        limit=limit,
        cursor=cursor,
    )
    return {
        "items": [EventOut(**item).model_dump() for item in res["items"]],
        "next_cursor": res["next_cursor"],
        "search_note": "Search matches space-separated tokens against normalized title, description, and symbols.",
    }


@router.get("/{event_id}")
def get_event_detail(
    event_id: str,
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    doc = get_event_doc(event_id)
    if not doc:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)
    if doc.get("editorial_status") != "published" and user.role != "admin":
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)

    related_context = []
    for sym in doc.get("related_symbols") or []:
        inst = get_instrument(sym)
        if inst:
            related_context.append(
                {
                    "symbol": inst["symbol"],
                    "name": inst["name"],
                    "instrument_type": inst["instrument_type"],
                    "first_date": inst.get("first_date"),
                    "last_date": inst.get("last_date"),
                    "row_count": int(inst.get("row_count", 0)),
                }
            )

    return {
        "event": EventOut(**doc).model_dump(),
        "related_instruments": related_context,
        "disclaimer": "Educational context only. Historical association does not establish causation.",
    }
