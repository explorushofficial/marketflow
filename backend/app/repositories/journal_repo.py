from datetime import datetime, timezone
from typing import Any, Dict, Optional

from google.api_core.exceptions import FailedPrecondition
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.core.errors import AppError
from app.core.quota import quota_tracker
from app.core.security import get_firestore_client


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_journal_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    db = get_firestore_client()
    db.collection("journal_entries").document(doc["id"]).set(doc)
    quota_tracker.record_write()
    return doc


def get_journal_doc(entry_id: str, user_id: str) -> Dict[str, Any]:
    db = get_firestore_client()
    snap = db.collection("journal_entries").document(entry_id).get()
    quota_tracker.record_read()
    if not snap.exists:
        raise AppError("NOT_FOUND", "Journal entry not found.", status_code=404)
    data = snap.to_dict() or {}
    if data.get("user_id") != user_id:
        raise AppError("NOT_FOUND", "Journal entry not found.", status_code=404)
    data["id"] = snap.id
    return data


def update_journal_doc(
    entry_id: str, user_id: str, updates: Dict[str, Any]
) -> Dict[str, Any]:
    cur = get_journal_doc(entry_id, user_id)
    db = get_firestore_client()
    updates["updated_at"] = _now_iso()
    db.collection("journal_entries").document(entry_id).update(updates)
    quota_tracker.record_write()
    return {**cur, **updates, "id": entry_id}


def delete_journal_doc(entry_id: str, user_id: str) -> None:
    _ = get_journal_doc(entry_id, user_id)
    db = get_firestore_client()
    db.collection("journal_entries").document(entry_id).delete()
    quota_tracker.record_write()


def list_journal_docs(
    *,
    user_id: str,
    symbol: Optional[str] = None,
    event_id: Optional[str] = None,
    limit: int = 20,
    cursor: Optional[str] = None,
) -> Dict[str, Any]:
    limit = max(1, min(limit, 50))
    db = get_firestore_client()
    query = db.collection("journal_entries").where(
        filter=FieldFilter("user_id", "==", user_id)
    )
    if symbol:
        query = query.where(filter=FieldFilter("instrument_symbol", "==", symbol))
    if event_id:
        query = query.where(filter=FieldFilter("related_event_id", "==", event_id))
    query = query.order_by("created_at", direction=firestore.Query.DESCENDING)

    try:
        if cursor:
            c_snap = db.collection("journal_entries").document(cursor).get()
            quota_tracker.record_read()
            if c_snap.exists:
                query = query.start_after(c_snap)

        snaps = list(query.limit(limit + 1).stream())
        quota_tracker.record_read(max(1, len(snaps)))
        has_more = len(snaps) > limit
        items = []
        for s in snaps[:limit]:
            d = s.to_dict() or {}
            d["id"] = s.id
            items.append(d)
        next_cursor = items[-1]["id"] if has_more and items else None
        return {"items": items, "next_cursor": next_cursor}
    except FailedPrecondition:
        snaps = list(
            db.collection("journal_entries")
            .where(filter=FieldFilter("user_id", "==", user_id))
            .limit(200)
            .stream()
        )
        quota_tracker.record_read(max(1, len(snaps)))
        all_items = []
        for s in snaps:
            d = s.to_dict() or {}
            if symbol and d.get("instrument_symbol") != symbol:
                continue
            if event_id and d.get("related_event_id") != event_id:
                continue
            d["id"] = s.id
            all_items.append(d)
        all_items.sort(key=lambda x: str(x.get("created_at", "")), reverse=True)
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
