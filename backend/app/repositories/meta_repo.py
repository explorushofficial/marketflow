from datetime import datetime, timezone
from typing import Any, Dict

from google.cloud import firestore

from app.core.quota import quota_tracker
from app.core.security import get_firestore_client

STATS_DOC_ID = "dataset_stats"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_dataset_stats() -> Dict[str, Any]:
    db = get_firestore_client()
    snap = db.collection("meta").document(STATS_DOC_ID).get()
    quota_tracker.record_read()
    if not snap.exists:
        return {
            "id": STATS_DOC_ID,
            "published_event_count": 0,
            "active_instrument_count": 0,
            "total_price_rows": 0,
            "as_of_date": None,
            "total_replay_sessions": 0,
            "updated_at": _now_iso(),
        }
    data = snap.to_dict() or {}
    data.setdefault("published_event_count", 0)
    data.setdefault("active_instrument_count", 0)
    data.setdefault("total_price_rows", 0)
    data.setdefault("as_of_date", None)
    data.setdefault("total_replay_sessions", 0)
    return data


def update_dataset_stats(
    *,
    published_event_delta: int = 0,
    active_instrument_delta: int = 0,
    price_rows_delta: int = 0,
    replay_sessions_delta: int = 0,
    candidate_as_of_date: str | None = None,
) -> Dict[str, Any]:
    db = get_firestore_client()
    ref = db.collection("meta").document(STATS_DOC_ID)
    transaction = db.transaction()

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        snap = ref.get(transaction=txn)
        quota_tracker.record_read()
        current = snap.to_dict() if snap.exists else {}
        now = _now_iso()
        cur_as_of = current.get("as_of_date")
        new_as_of = cur_as_of
        if candidate_as_of_date and (not cur_as_of or candidate_as_of_date > cur_as_of):
            new_as_of = candidate_as_of_date
        updated = {
            "id": STATS_DOC_ID,
            "published_event_count": max(
                0, int(current.get("published_event_count", 0)) + published_event_delta
            ),
            "active_instrument_count": max(
                0, int(current.get("active_instrument_count", 0)) + active_instrument_delta
            ),
            "total_price_rows": max(
                0, int(current.get("total_price_rows", 0)) + price_rows_delta
            ),
            "as_of_date": new_as_of,
            "total_replay_sessions": max(
                0, int(current.get("total_replay_sessions", 0)) + replay_sessions_delta
            ),
            "updated_at": now,
        }
        txn.set(ref, updated)
        quota_tracker.record_write()
        return updated

    return _txn(transaction)
