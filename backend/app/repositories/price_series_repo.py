import threading
import time
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.core.quota import quota_tracker
from app.core.security import get_firestore_client
from app.repositories.instruments_repo import instrument_doc_id, normalize_symbol


def price_bucket_doc_id(symbol: str, year: int) -> str:
    return f"{instrument_doc_id(symbol)}_{year}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class PriceBucketCache:
    """In-process LRU cache for yearly price_series buckets with batch-ID invalidation and TTL."""

    def __init__(self, max_entries: int = 64, ttl_seconds: int = 300) -> None:
        self._lock = threading.Lock()
        self._max_entries = max_entries
        self._ttl = ttl_seconds
        self._store: OrderedDict[str, Tuple[float, Optional[str], Dict[str, Any]]] = OrderedDict()

    def get(self, doc_id: str, expected_batch_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            item = self._store.get(doc_id)
            if item is None:
                return None
            ts, batch_id, data = item
            if now - ts > self._ttl:
                del self._store[doc_id]
                return None
            if expected_batch_id and batch_id != expected_batch_id:
                del self._store[doc_id]
                return None
            self._store.move_to_end(doc_id)
            quota_tracker.record_cache_hit()
            return data

    def put(self, doc_id: str, data: Dict[str, Any]) -> None:
        now = time.monotonic()
        batch_id = data.get("last_import_batch_id")
        with self._lock:
            self._store[doc_id] = (now, batch_id, data)
            self._store.move_to_end(doc_id)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def invalidate_symbol(self, symbol: str) -> None:
        prefix = f"{instrument_doc_id(symbol)}_"
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for k in keys:
                del self._store[k]

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


price_cache = PriceBucketCache()


def get_year_bucket(symbol: str, year: int, use_cache: bool = True) -> Optional[Dict[str, Any]]:
    doc_id = price_bucket_doc_id(symbol, year)
    if use_cache:
        cached = price_cache.get(doc_id)
        if cached is not None:
            return cached
    db = get_firestore_client()
    snap = db.collection("price_series").document(doc_id).get()
    quota_tracker.record_read()
    if not snap.exists:
        return None
    data = snap.to_dict() or {}
    data["id"] = snap.id
    price_cache.put(doc_id, data)
    return data


def list_year_buckets_for_symbol(symbol: str) -> List[Dict[str, Any]]:
    norm_sym = normalize_symbol(symbol)
    db = get_firestore_client()
    snaps = list(
        db.collection("price_series")
        .where(filter=FieldFilter("symbol", "==", norm_sym))
        .stream()
    )
    quota_tracker.record_read(max(1, len(snaps)))
    buckets = []
    for snap in snaps:
        d = snap.to_dict() or {}
        d["id"] = snap.id
        buckets.append(d)
        price_cache.put(snap.id, d)
    buckets.sort(key=lambda b: int(b.get("year", 0)))
    return buckets


def merge_year_bucket_rows(
    *,
    instrument_id: str,
    symbol: str,
    year: int,
    incoming_rows: List[Dict[str, Any]],
    adjustment_basis: str,
    source_name: str,
    source_url: str,
    import_batch_id: str,
) -> Tuple[int, int, int, int, Optional[str], Optional[str]]:
    """
    Transactionally merge rows for a single (symbol, year) bucket.
    Returns (new_count, updated_count, duplicate_count, total_bucket_rows, first_date, last_date).
    """
    norm_sym = normalize_symbol(symbol)
    doc_id = price_bucket_doc_id(norm_sym, year)
    db = get_firestore_client()
    ref = db.collection("price_series").document(doc_id)
    transaction = db.transaction()

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Tuple[int, int, int, int, Optional[str], Optional[str]]:
        snap = ref.get(transaction=txn)
        quota_tracker.record_read()
        existing_data = snap.to_dict() if snap.exists else {}
        existing_rows: List[Dict[str, Any]] = list(existing_data.get("rows") or [])
        by_date: Dict[str, Dict[str, Any]] = {str(r["d"]): r for r in existing_rows}

        new_count = 0
        updated_count = 0
        dup_count = 0

        for row in incoming_rows:
            d = str(row["d"])
            if d not in by_date:
                by_date[d] = row
                new_count += 1
            else:
                prev = by_date[d]
                if (
                    prev.get("o") == row.get("o")
                    and prev.get("h") == row.get("h")
                    and prev.get("l") == row.get("l")
                    and prev.get("c") == row.get("c")
                    and prev.get("v") == row.get("v")
                    and prev.get("adj") == row.get("adj")
                ):
                    dup_count += 1
                else:
                    by_date[d] = row
                    updated_count += 1

        sorted_rows = [by_date[d] for d in sorted(by_date.keys())]
        first_date = sorted_rows[0]["d"] if sorted_rows else None
        last_date = sorted_rows[-1]["d"] if sorted_rows else None
        existing_basis = existing_data.get("adjustment_basis")
        merged_basis = (
            adjustment_basis
            if not existing_basis or existing_basis == adjustment_basis
            else "mixed"
        )

        payload = {
            "id": doc_id,
            "instrument_id": instrument_id,
            "symbol": norm_sym,
            "year": year,
            "adjustment_basis": merged_basis,
            "source_name": source_name,
            "source_url": source_url,
            "last_import_batch_id": import_batch_id,
            "first_date": first_date,
            "last_date": last_date,
            "row_count": len(sorted_rows),
            "updated_at": _now_iso(),
            "rows": sorted_rows,
        }
        txn.set(ref, payload)
        quota_tracker.record_write()
        price_cache.put(doc_id, payload)
        return new_count, updated_count, dup_count, len(sorted_rows), first_date, last_date

    return _txn(transaction)


def save_import_batch(batch_doc: Dict[str, Any]) -> None:
    db = get_firestore_client()
    db.collection("import_batches").document(batch_doc["id"]).set(batch_doc)
    quota_tracker.record_write()


def list_import_batches(limit: int = 20, cursor: Optional[str] = None) -> Dict[str, Any]:
    limit = max(1, min(limit, 50))
    db = get_firestore_client()
    query = db.collection("import_batches").order_by(
        "created_at", direction=firestore.Query.DESCENDING
    )
    if cursor:
        cursor_snap = db.collection("import_batches").document(cursor).get()
        quota_tracker.record_read()
        if cursor_snap.exists:
            query = query.start_after(cursor_snap)
    snaps = list(query.limit(limit + 1).stream())
    quota_tracker.record_read(max(1, len(snaps)))
    has_more = len(snaps) > limit
    page = snaps[:limit]
    items = []
    for s in page:
        d = s.to_dict() or {}
        d["id"] = s.id
        items.append(d)
    next_cursor = items[-1]["id"] if has_more and items else None
    return {"items": items, "next_cursor": next_cursor}
