from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from google.cloud import firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from app.core.errors import AppError
from app.core.quota import quota_tracker
from app.core.security import get_firestore_client
from app.repositories.meta_repo import update_dataset_stats


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_symbol(symbol: str) -> str:
    return " ".join(symbol.strip().upper().split())


def instrument_doc_id(symbol: str) -> str:
    return normalize_symbol(symbol).replace(" ", "_")


def list_instruments(include_inactive: bool = False) -> List[Dict[str, Any]]:
    db = get_firestore_client()
    query = db.collection("instruments")
    if not include_inactive:
        query = query.where(filter=FieldFilter("is_active", "==", True))
    docs = list(query.stream())
    quota_tracker.record_read(max(1, len(docs)))
    items = []
    for snap in docs:
        d = snap.to_dict() or {}
        d["id"] = snap.id
        items.append(d)
    items.sort(key=lambda x: (x.get("instrument_type", ""), x.get("symbol", "")))
    return items


def get_instrument(symbol: str) -> Optional[Dict[str, Any]]:
    db = get_firestore_client()
    doc_id = instrument_doc_id(symbol)
    snap = db.collection("instruments").document(doc_id).get()
    quota_tracker.record_read()
    if not snap.exists:
        return None
    data = snap.to_dict() or {}
    data["id"] = snap.id
    return data


def create_instrument(
    *,
    symbol: str,
    name: str,
    exchange: str,
    instrument_type: str,
    sector: Optional[str],
    is_active: bool,
) -> Dict[str, Any]:
    norm_sym = normalize_symbol(symbol)
    doc_id = instrument_doc_id(norm_sym)
    db = get_firestore_client()
    ref = db.collection("instruments").document(doc_id)
    snap = ref.get()
    quota_tracker.record_read()
    if snap.exists:
        raise AppError(
            "INSTRUMENT_EXISTS",
            f"Instrument '{norm_sym}' already exists.",
            status_code=409,
        )
    now = _now_iso()
    doc = {
        "id": doc_id,
        "symbol": norm_sym,
        "name": name.strip(),
        "exchange": exchange.strip().upper(),
        "instrument_type": instrument_type,
        "sector": sector.strip() if sector else None,
        "is_active": is_active,
        "first_date": None,
        "last_date": None,
        "row_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    ref.set(doc)
    quota_tracker.record_write()
    if is_active:
        update_dataset_stats(active_instrument_delta=1)
    return doc


def upsert_instrument_seed(
    *,
    symbol: str,
    name: str,
    exchange: str,
    instrument_type: str,
    sector: Optional[str],
) -> tuple[Dict[str, Any], bool]:
    norm_sym = normalize_symbol(symbol)
    doc_id = instrument_doc_id(norm_sym)
    db = get_firestore_client()
    ref = db.collection("instruments").document(doc_id)
    snap = ref.get()
    quota_tracker.record_read()
    if snap.exists:
        data = snap.to_dict() or {}
        data["id"] = snap.id
        return data, False
    now = _now_iso()
    doc = {
        "id": doc_id,
        "symbol": norm_sym,
        "name": name,
        "exchange": exchange,
        "instrument_type": instrument_type,
        "sector": sector,
        "is_active": True,
        "first_date": None,
        "last_date": None,
        "row_count": 0,
        "created_at": now,
        "updated_at": now,
    }
    ref.set(doc)
    quota_tracker.record_write()
    update_dataset_stats(active_instrument_delta=1)
    return doc, True


def update_instrument(
    symbol: str,
    *,
    name: Optional[str] = None,
    sector: Optional[str] = None,
    is_active: Optional[bool] = None,
) -> Dict[str, Any]:
    doc_id = instrument_doc_id(symbol)
    db = get_firestore_client()
    ref = db.collection("instruments").document(doc_id)
    transaction = db.transaction()
    delta = 0

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        nonlocal delta
        snap = ref.get(transaction=txn)
        quota_tracker.record_read()
        if not snap.exists:
            raise AppError(
                "NOT_FOUND",
                f"Instrument '{normalize_symbol(symbol)}' not found.",
                status_code=404,
            )
        cur = snap.to_dict() or {}
        updates: Dict[str, Any] = {"updated_at": _now_iso()}
        if name is not None:
            updates["name"] = name.strip()
        if sector is not None:
            updates["sector"] = sector.strip() or None
        if is_active is not None and bool(cur.get("is_active", True)) != is_active:
            updates["is_active"] = is_active
            delta = 1 if is_active else -1
        txn.update(ref, updates)
        quota_tracker.record_write()
        merged = {**cur, **updates, "id": snap.id}
        return merged

    result = _txn(transaction)
    if delta != 0:
        update_dataset_stats(active_instrument_delta=delta)
    return result


def update_instrument_coverage(
    symbol: str,
    *,
    first_date: Optional[str],
    last_date: Optional[str],
    row_count: int,
) -> None:
    doc_id = instrument_doc_id(symbol)
    db = get_firestore_client()
    ref = db.collection("instruments").document(doc_id)
    ref.update(
        {
            "first_date": first_date,
            "last_date": last_date,
            "row_count": row_count,
            "updated_at": _now_iso(),
        }
    )
    quota_tracker.record_write()
