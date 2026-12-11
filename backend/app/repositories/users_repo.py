from datetime import datetime, timezone
from typing import Any, Dict, Optional

from google.cloud import firestore

from app.core.errors import AppError
from app.core.security import get_firestore_client


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_user_doc(uid: str) -> Optional[Dict[str, Any]]:
    db = get_firestore_client()
    snap = db.collection("users").document(uid).get()
    if not snap.exists:
        return None
    data = snap.to_dict() or {}
    data["uid"] = snap.id
    return data


def bootstrap_user_doc(uid: str, email: str, display_name: str) -> Dict[str, Any]:
    db = get_firestore_client()
    ref = db.collection("users").document(uid)
    transaction = db.transaction()

    @firestore.transactional
    def _txn(txn: firestore.Transaction) -> Dict[str, Any]:
        snap = ref.get(transaction=txn)
        if snap.exists:
            existing = snap.to_dict() or {}
            existing["uid"] = snap.id
            if not bool(existing.get("is_active", True)):
                raise AppError(
                    "ACCOUNT_INACTIVE",
                    "Your account has been deactivated. Contact an administrator.",
                    status_code=403,
                )
            return existing

        now = _now_iso()
        doc = {
            "id": uid,
            "uid": uid,
            "email": email,
            "display_name": (display_name or email.split("@")[0] or "Learner")[:80],
            "role": "user",
            "is_active": True,
            "created_at": now,
            "updated_at": now,
        }
        txn.set(ref, doc)
        return doc

    return _txn(transaction)


def update_user_display_name(uid: str, display_name: str) -> Dict[str, Any]:
    db = get_firestore_client()
    ref = db.collection("users").document(uid)
    cleaned = display_name.strip()
    if not cleaned:
        raise AppError("VALIDATION_ERROR", "Display name cannot be blank.", status_code=422)
    now = _now_iso()
    ref.update({"display_name": cleaned[:80], "updated_at": now})
    snap = ref.get()
    data = snap.to_dict() or {}
    data["uid"] = snap.id
    return data
