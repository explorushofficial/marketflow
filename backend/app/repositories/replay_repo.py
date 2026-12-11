from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from google.api_core.exceptions import FailedPrecondition
from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.core.errors import AppError
from app.core.quota import quota_tracker
from app.core.security import get_firestore_client


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_replay_session(session_id: str, user_id: str) -> Dict[str, Any]:
    db = get_firestore_client()
    snap = db.collection("replay_sessions").document(session_id).get()
    quota_tracker.record_read()
    if not snap.exists:
        raise AppError("NOT_FOUND", "Replay session not found.", status_code=404)
    data = snap.to_dict() or {}
    if data.get("user_id") != user_id:
        # Never reveal existence of another user's resource (404, not 403)
        raise AppError("NOT_FOUND", "Replay session not found.", status_code=404)
    data["id"] = snap.id
    return data


def list_replay_sessions(
    *, user_id: str, limit: int = 20, cursor: Optional[str] = None
) -> Dict[str, Any]:
    limit = max(1, min(limit, 50))
    db = get_firestore_client()
    query = (
        db.collection("replay_sessions")
        .where(filter=FieldFilter("user_id", "==", user_id))
        .order_by("updated_at", direction=firestore.Query.DESCENDING)
    )
    try:
        if cursor:
            c_snap = db.collection("replay_sessions").document(cursor).get()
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
            db.collection("replay_sessions")
            .where(filter=FieldFilter("user_id", "==", user_id))
            .limit(200)
            .stream()
        )
        quota_tracker.record_read(max(1, len(snaps)))
        all_items = [{**(s.to_dict() or {}), "id": s.id} for s in snaps]
        all_items.sort(key=lambda x: str(x.get("updated_at", "")), reverse=True)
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


def list_session_orders(session_id: str) -> List[Dict[str, Any]]:
    db = get_firestore_client()
    try:
        snaps = list(
            db.collection("replay_orders")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .order_by("created_at", direction=firestore.Query.ASCENDING)
            .stream()
        )
    except FailedPrecondition:
        snaps = list(
            db.collection("replay_orders")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .stream()
        )
    quota_tracker.record_read(max(1, len(snaps)))
    items = []
    for s in snaps:
        d = s.to_dict() or {}
        d["id"] = s.id
        items.append(d)
    items.sort(key=lambda x: str(x.get("created_at", "")))
    return items


def find_order_by_idempotency(
    session_id: str, idempotency_key: str
) -> Optional[Dict[str, Any]]:
    db = get_firestore_client()
    try:
        snaps = list(
            db.collection("replay_orders")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .where(filter=FieldFilter("idempotency_key", "==", idempotency_key))
            .limit(1)
            .stream()
        )
    except FailedPrecondition:
        snaps = [
            s
            for s in db.collection("replay_orders")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .stream()
            if (s.to_dict() or {}).get("idempotency_key") == idempotency_key
        ]
    quota_tracker.record_read()
    if not snaps:
        return None
    d = snaps[0].to_dict() or {}
    d["id"] = snaps[0].id
    return d


def list_session_equity_points(
    session_id: str, max_date: str
) -> List[Dict[str, Any]]:
    db = get_firestore_client()
    try:
        snaps = list(
            db.collection("replay_equity_points")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .order_by("date", direction=firestore.Query.ASCENDING)
            .stream()
        )
    except FailedPrecondition:
        snaps = list(
            db.collection("replay_equity_points")
            .where(filter=FieldFilter("session_id", "==", session_id))
            .stream()
        )
    quota_tracker.record_read(max(1, len(snaps)))
    points = []
    for s in snaps:
        d = s.to_dict() or {}
        if str(d.get("date", "")) <= max_date:
            d["id"] = s.id
            points.append(d)
    points.sort(key=lambda x: str(x.get("date", "")))
    return points
