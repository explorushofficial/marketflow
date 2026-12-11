from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from google.api_core.exceptions import FailedPrecondition
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.core.errors import AppError
from app.core.quota import quota_tracker
from app.core.security import get_firestore_client
from app.repositories.meta_repo import update_dataset_stats


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_search_text(title: str, description: str, related_symbols: List[str]) -> str:
    parts = [title.strip(), description.strip(), " ".join(related_symbols)]
    return " ".join(p.lower() for p in parts if p).strip()


def get_event_doc(event_id: str) -> Optional[Dict[str, Any]]:
    db = get_firestore_client()
    snap = db.collection("events").document(event_id).get()
    quota_tracker.record_read()
    if not snap.exists:
        return None
    data = snap.to_dict() or {}
    data["id"] = snap.id
    return data


def create_event_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    db = get_firestore_client()
    db.collection("events").document(doc["id"]).set(doc)
    quota_tracker.record_write()
    return doc


def update_event_doc(event_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
    db = get_firestore_client()
    ref = db.collection("events").document(event_id)
    snap = ref.get()
    quota_tracker.record_read()
    if not snap.exists:
        raise AppError("NOT_FOUND", "Event not found.", status_code=404)
    cur = snap.to_dict() or {}
    updates["updated_at"] = _now_iso()
    ref.update(updates)
    quota_tracker.record_write()
    return {**cur, **updates, "id": snap.id}


def transition_event_status(
    *,
    event_id: str,
    target_status: str,
    reviewed_by: Optional[str] = None,
    review_note: Optional[str] = None,
    verified_against_source: Optional[bool] = None,
) -> Dict[str, Any]:
    db = get_firestore_client()
    ref = db.collection("events").document(event_id)
    transaction = db.transaction()
    published_delta = 0

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        nonlocal published_delta
        snap = ref.get(transaction=txn)
        quota_tracker.record_read()
        if not snap.exists:
            raise AppError("NOT_FOUND", "Event not found.", status_code=404)
        cur = snap.to_dict() or {}
        prev_status = cur.get("editorial_status", "draft")
        now = _now_iso()

        updates: Dict[str, Any] = {
            "editorial_status": target_status,
            "updated_at": now,
        }
        if reviewed_by is not None:
            updates["reviewed_by"] = reviewed_by
        if review_note is not None:
            updates["review_note"] = review_note
        if verified_against_source is not None:
            updates["verified_against_source"] = verified_against_source
        if target_status == "published":
            updates["published_at"] = now
            if prev_status != "published":
                published_delta = 1
        elif prev_status == "published" and target_status != "published":
            published_delta = -1

        txn.update(ref, updates)
        quota_tracker.record_write()
        return {**cur, **updates, "id": snap.id}

    result = _txn(transaction)
    if published_delta != 0:
        update_dataset_stats(published_event_delta=published_delta)
    return result


def list_events(
    *,
    editorial_status: Optional[str] = "published",
    category: Optional[str] = None,
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    q: Optional[str] = None,
    sort: str = "date_desc",
    limit: int = 20,
    cursor: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Query events from Firestore with composite index on (editorial_status, [category], event_date).
    Note on Firestore search limitation: Firestore does not support arbitrary full-text substring
    indexes natively, so when `q` is provided we filter over the normalized `search_text` field
    on a bounded window of matching documents (up to 200) using case-insensitive token matching.
    """
    limit = max(1, min(limit, 50))
    db = get_firestore_client()
    query = db.collection("events")
    if editorial_status:
        query = query.where(filter=FieldFilter("editorial_status", "==", editorial_status))
    if category:
        query = query.where(filter=FieldFilter("category", "==", category))
    if from_date:
        query = query.where(filter=FieldFilter("event_date", ">=", from_date))
    if to_date:
        query = query.where(filter=FieldFilter("event_date", "<=", to_date))

    direction = (
        firestore.Query.ASCENDING if sort == "date_asc" else firestore.Query.DESCENDING
    )
    query = query.order_by("event_date", direction=direction)

    tokens = [t for t in (q or "").strip().lower().split() if t]
    if tokens:
        try:
            snaps = list(query.limit(200).stream())
        except FailedPrecondition:
            snaps = _fallback_events_stream(
                db, editorial_status=editorial_status, category=category,
                from_date=from_date, to_date=to_date, sort=sort, limit=200,
            )
        quota_tracker.record_read(max(1, len(snaps)))
        matched = []
        for s in snaps:
            d = s if isinstance(s, dict) else {**(s.to_dict() or {}), "id": s.id}
            st = str(d.get("search_text") or "")
            if all(tok in st for tok in tokens):
                matched.append(d)
        start_idx = 0
        if cursor:
            for idx, item in enumerate(matched):
                if item["id"] == cursor:
                    start_idx = idx + 1
                    break
        page = matched[start_idx : start_idx + limit]
        has_more = (start_idx + limit) < len(matched)
        next_cursor = page[-1]["id"] if has_more and page else None
        return {"items": page, "next_cursor": next_cursor}

    try:
        if cursor:
            cursor_snap = db.collection("events").document(cursor).get()
            quota_tracker.record_read()
            if cursor_snap.exists:
                query = query.start_after(cursor_snap)

        snaps = list(query.limit(limit + 1).stream())
        quota_tracker.record_read(max(1, len(snaps)))
        has_more = len(snaps) > limit
        page_snaps = snaps[:limit]
        items = []
        for s in page_snaps:
            d = s.to_dict() or {}
            d["id"] = s.id
            items.append(d)
        next_cursor = items[-1]["id"] if has_more and items else None
        return {"items": items, "next_cursor": next_cursor}
    except FailedPrecondition:
        all_items = _fallback_events_stream(
            db, editorial_status=editorial_status, category=category,
            from_date=from_date, to_date=to_date, sort=sort, limit=200,
        )
        start_idx = 0
        if cursor:
            for idx, item in enumerate(all_items):
                if item["id"] == cursor:
                    start_idx = idx + 1
                    break
        page = all_items[start_idx : start_idx + limit]
        has_more = (start_idx + limit) < len(all_items)
        next_cursor = page[-1]["id"] if has_more and page else None
        return {"items": page, "next_cursor": next_cursor}


def _fallback_events_stream(
    db: firestore.Client,
    *,
    editorial_status: Optional[str],
    category: Optional[str],
    from_date: Optional[str],
    to_date: Optional[str],
    sort: str,
    limit: int,
) -> List[Dict[str, Any]]:
    base = db.collection("events")
    if editorial_status:
        base = base.where(filter=FieldFilter("editorial_status", "==", editorial_status))
    snaps = list(base.limit(limit).stream())
    quota_tracker.record_read(max(1, len(snaps)))
    items: List[Dict[str, Any]] = []
    for s in snaps:
        d = s.to_dict() or {}
        d["id"] = s.id
        if category and d.get("category") != category:
            continue
        ev_date = str(d.get("event_date", ""))
        if from_date and ev_date < from_date:
            continue
        if to_date and ev_date > to_date:
            continue
        items.append(d)
    items.sort(key=lambda x: str(x.get("event_date", "")), reverse=(sort != "date_asc"))
    return items


def list_published_events_in_anchor_range(
    start_date: str, end_date: str, exclude_event_id: Optional[str] = None
) -> List[Dict[str, Any]]:
    db = get_firestore_client()
    query = (
        db.collection("events")
        .where(filter=FieldFilter("editorial_status", "==", "published"))
        .where(filter=FieldFilter("anchor_trading_date", ">=", start_date))
        .where(filter=FieldFilter("anchor_trading_date", "<=", end_date))
        .order_by("anchor_trading_date", direction=firestore.Query.ASCENDING)
    )
    try:
        snaps = list(query.limit(50).stream())
    except FailedPrecondition:
        snaps = list(
            db.collection("events")
            .where(filter=FieldFilter("editorial_status", "==", "published"))
            .limit(200)
            .stream()
        )
    quota_tracker.record_read(max(1, len(snaps)))
    results = []
    for s in snaps:
        if exclude_event_id and s.id == exclude_event_id:
            continue
        d = s.to_dict() or {}
        ad = str(d.get("anchor_trading_date", ""))
        if start_date <= ad <= end_date:
            d["id"] = s.id
            results.append(d)
    results.sort(key=lambda x: str(x.get("anchor_trading_date", "")))
    return results
