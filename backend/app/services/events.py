import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.errors import AppError
from app.models.events import (
    EventCreateRequest,
    EventPublishRequest,
    EventRejectRequest,
    EventUpdateRequest,
)
from app.repositories.events_repo import (
    build_search_text,
    create_event_doc,
    get_event_doc,
    transition_event_status,
    update_event_doc,
)
from app.repositories.instruments_repo import normalize_symbol
from app.services.market_data import get_price_rows


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def propose_anchor_trading_date(
    *,
    event_date: str,
    event_time_ist: Optional[str] = None,
    symbol: str = "NIFTY 50",
) -> Tuple[str, str, str]:
    """
    Propose Day 0 anchor trading date according to MARKETFLOW timing rules:
    - If event_date is a trading session and time is <= 15:30 IST (or unspecified), Day 0 = event_date.
    - If event_date is a non-trading day or time > 15:30 IST, Day 0 = next trading session.
    Returns (proposed_date, calendar_source, reason).
    """
    after_close = bool(event_time_ist and event_time_ist > "15:30")
    dt = date.fromisoformat(event_date)
    start_bound = (dt - timedelta(days=5)).isoformat()
    end_bound = (dt + timedelta(days=20)).isoformat()

    rows, _ = get_price_rows(symbol, start_date=start_bound, end_date=end_bound)
    trading_dates = [str(r["d"]) for r in rows]

    if trading_dates:
        if event_date in trading_dates and not after_close:
            return (
                event_date,
                f"price_calendar:{symbol}",
                "Event date is a trading session and occurred before/at 15:30 IST close.",
            )
        for td in trading_dates:
            if after_close and td > event_date:
                return (
                    td,
                    f"price_calendar:{symbol}",
                    "Event occurred after 15:30 IST close; anchored to next trading session.",
                )
            if not after_close and td >= event_date:
                return (
                    td,
                    f"price_calendar:{symbol}",
                    "Event date was a non-trading day; anchored to next trading session.",
                )

    # Fallback when price calendar has not yet been imported for that date range
    cur = dt + timedelta(days=1) if after_close else dt
    while cur.weekday() >= 5:
        cur += timedelta(days=1)
    reason = (
        "No imported price calendar covers this date; proposed next weekday (Mon-Fri). "
        "Confirm after importing historical price data."
    )
    return cur.isoformat(), "weekday_fallback", reason


def create_event(payload: EventCreateRequest, created_by: str) -> Dict[str, Any]:
    symbols = [normalize_symbol(s) for s in payload.related_symbols if s.strip()]
    anchor = payload.anchor_trading_date
    if not anchor:
        ref_sym = symbols[0] if symbols else "NIFTY 50"
        anchor, _, _ = propose_anchor_trading_date(
            event_date=payload.event_date,
            event_time_ist=payload.event_time_ist,
            symbol=ref_sym,
        )
    now = _now_iso()
    doc = {
        "id": f"evt_{uuid.uuid4().hex[:12]}",
        "title": payload.title.strip(),
        "category": payload.category,
        "description": payload.description.strip(),
        "search_text": build_search_text(payload.title, payload.description, symbols),
        "event_date": payload.event_date,
        "event_time_ist": payload.event_time_ist,
        "anchor_trading_date": anchor,
        "anchor_override_note": payload.anchor_override_note.strip()
        if payload.anchor_override_note
        else None,
        "related_symbols": symbols,
        "source_name": payload.source_name.strip(),
        "source_url": payload.source_url.strip(),
        "editorial_status": "draft",
        "verified_against_source": False,
        "reviewed_by": None,
        "review_note": None,
        "published_at": None,
        "created_by": created_by,
        "created_at": now,
        "updated_at": now,
    }
    return create_event_doc(doc)


def edit_event(event_id: str, payload: EventUpdateRequest) -> Dict[str, Any]:
    cur = get_event_doc(event_id)
    if not cur:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)

    updates: Dict[str, Any] = {}
    if payload.title is not None:
        updates["title"] = payload.title.strip()
    if payload.category is not None:
        updates["category"] = payload.category
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.event_date is not None:
        updates["event_date"] = payload.event_date
    if payload.event_time_ist is not None:
        updates["event_time_ist"] = payload.event_time_ist
    if payload.anchor_trading_date is not None:
        updates["anchor_trading_date"] = payload.anchor_trading_date
    if payload.anchor_override_note is not None:
        updates["anchor_override_note"] = payload.anchor_override_note.strip() or None
    if payload.related_symbols is not None:
        updates["related_symbols"] = [
            normalize_symbol(s) for s in payload.related_symbols if s.strip()
        ]
    if payload.source_name is not None:
        updates["source_name"] = payload.source_name.strip()
    if payload.source_url is not None:
        updates["source_url"] = payload.source_url.strip()

    new_title = updates.get("title", cur["title"])
    new_desc = updates.get("description", cur["description"])
    new_syms = updates.get("related_symbols", cur.get("related_symbols", []))
    updates["search_text"] = build_search_text(new_title, new_desc, new_syms)

    return update_event_doc(event_id, updates)


def submit_event_for_review(event_id: str) -> Dict[str, Any]:
    cur = get_event_doc(event_id)
    if not cur:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)
    if cur.get("editorial_status") not in ("draft", "rejected"):
        raise AppError(
            "INVALID_TRANSITION",
            "Only draft or rejected events can be submitted for review.",
            status_code=422,
        )
    return transition_event_status(event_id=event_id, target_status="in_review")


def publish_event(
    event_id: str, payload: EventPublishRequest, reviewer_uid: str
) -> Dict[str, Any]:
    cur = get_event_doc(event_id)
    if not cur:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)
    if not payload.verified_against_source:
        raise AppError(
            "VERIFICATION_REQUIRED",
            "Admin confirmation ('I have verified this against the source.') is required before publishing.",
            status_code=422,
        )
    source_url = str(cur.get("source_url") or "").strip()
    if not source_url.startswith("https://"):
        raise AppError(
            "INVALID_SOURCE_URL",
            "Publishing requires an authoritative source_url starting with https://.",
            status_code=422,
        )
    if not str(cur.get("source_name") or "").strip():
        raise AppError(
            "SOURCE_NAME_REQUIRED",
            "Publishing requires a non-empty source_name.",
            status_code=422,
        )
    return transition_event_status(
        event_id=event_id,
        target_status="published",
        reviewed_by=reviewer_uid,
        review_note=payload.review_note.strip() if payload.review_note else None,
        verified_against_source=True,
    )


def reject_event(
    event_id: str, payload: EventRejectRequest, reviewer_uid: str
) -> Dict[str, Any]:
    return transition_event_status(
        event_id=event_id,
        target_status="rejected",
        reviewed_by=reviewer_uid,
        review_note=payload.review_note.strip(),
        verified_against_source=False,
    )
