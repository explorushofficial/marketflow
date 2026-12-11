import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.core.errors import AppError
from app.models.journal import JournalCreateRequest, JournalUpdateRequest
from app.repositories.events_repo import get_event_doc
from app.repositories.instruments_repo import get_instrument, normalize_symbol
from app.repositories.journal_repo import (
    create_journal_doc,
    delete_journal_doc,
    get_journal_doc,
    list_journal_docs,
    update_journal_doc,
)
from app.repositories.replay_repo import get_replay_session
from app.services.replay import get_replay_summary

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _clean_text(val: Optional[str]) -> str:
    if not val:
        return ""
    return _CONTROL_CHARS_RE.sub("", val).strip()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_references(
    *,
    user_id: str,
    related_event_id: Optional[str],
    instrument_symbol: Optional[str],
    replay_session_id: Optional[str],
) -> Optional[str]:
    if related_event_id:
        evt = get_event_doc(related_event_id)
        if not evt or evt.get("editorial_status") != "published":
            raise AppError("NOT_FOUND", "Referenced published event not found.", status_code=404)

    norm_sym: Optional[str] = None
    if instrument_symbol and instrument_symbol.strip():
        norm_sym = normalize_symbol(instrument_symbol)
        inst = get_instrument(norm_sym)
        if not inst:
            raise AppError("NOT_FOUND", f"Referenced instrument '{norm_sym}' not found.", status_code=404)

    if replay_session_id:
        get_replay_session(replay_session_id, user_id)

    return norm_sym


def create_journal_entry(user_id: str, payload: JournalCreateRequest) -> Dict[str, Any]:
    event_id = payload.related_event_id.strip() if payload.related_event_id else None
    session_id = payload.replay_session_id.strip() if payload.replay_session_id else None
    norm_sym = _validate_references(
        user_id=user_id,
        related_event_id=event_id,
        instrument_symbol=payload.instrument_symbol,
        replay_session_id=session_id,
    )

    now = _now_iso()
    doc = {
        "id": f"jrn_{uuid.uuid4().hex[:12]}",
        "user_id": user_id,
        "title": _clean_text(payload.title),
        "hypothesis": _clean_text(payload.hypothesis),
        "expected_outcome": _clean_text(payload.expected_outcome),
        "reason_for_decision": _clean_text(payload.reason_for_decision),
        "risk_note": _clean_text(payload.risk_note),
        "actual_observation": _clean_text(payload.actual_observation),
        "comparison_with_expectation": _clean_text(payload.comparison_with_expectation),
        "lessons_learned": _clean_text(payload.lessons_learned),
        "alternative_actions": _clean_text(payload.alternative_actions),
        "related_event_id": event_id or None,
        "instrument_symbol": norm_sym,
        "replay_session_id": session_id or None,
        "created_at": now,
        "updated_at": now,
    }
    return create_journal_doc(doc)


def get_journal_entry_with_context(entry_id: str, user_id: str) -> Dict[str, Any]:
    entry = get_journal_doc(entry_id, user_id)
    linked_replay_context: Optional[Dict[str, Any]] = None
    sid = entry.get("replay_session_id")
    if sid:
        sess = get_replay_session(sid, user_id)
        if sess.get("status") == "completed":
            linked_replay_context = {
                "status": "completed",
                "summary": get_replay_summary(session_id=sid, user_id=user_id),
            }
        else:
            # Strict no-look-ahead: never expose future data or summary for active sessions
            linked_replay_context = {
                "status": sess.get("status", "active"),
                "symbol": sess.get("symbol"),
                "start_date": sess.get("start_date"),
                "current_visible_date": sess.get("current_visible_date"),
                "summary": None,
                "note": "Replay session is still active; post-replay summary unlocks upon completion.",
            }
    return {"entry": entry, "linked_replay": linked_replay_context}


def update_journal_entry(
    entry_id: str, user_id: str, payload: JournalUpdateRequest
) -> Dict[str, Any]:
    updates: Dict[str, Any] = {}
    text_fields = (
        "title",
        "hypothesis",
        "expected_outcome",
        "reason_for_decision",
        "risk_note",
        "actual_observation",
        "comparison_with_expectation",
        "lessons_learned",
        "alternative_actions",
    )
    for field in text_fields:
        val = getattr(payload, field)
        if val is not None:
            cleaned = _clean_text(val)
            if field in ("title", "hypothesis", "expected_outcome") and len(cleaned) < 2:
                raise AppError(
                    "VALIDATION_ERROR", f"{field} must be at least 2 characters.", status_code=422
                )
            updates[field] = cleaned

    if (
        payload.related_event_id is not None
        or payload.instrument_symbol is not None
        or payload.replay_session_id is not None
    ):
        norm_sym = _validate_references(
            user_id=user_id,
            related_event_id=payload.related_event_id.strip()
            if payload.related_event_id
            else None,
            instrument_symbol=payload.instrument_symbol,
            replay_session_id=payload.replay_session_id.strip()
            if payload.replay_session_id
            else None,
        )
        if payload.related_event_id is not None:
            updates["related_event_id"] = payload.related_event_id.strip() or None
        if payload.instrument_symbol is not None:
            updates["instrument_symbol"] = norm_sym
        if payload.replay_session_id is not None:
            updates["replay_session_id"] = payload.replay_session_id.strip() or None

    return update_journal_doc(entry_id, user_id, updates)


def remove_journal_entry(entry_id: str, user_id: str) -> None:
    delete_journal_doc(entry_id, user_id)


def list_user_journal(
    *,
    user_id: str,
    symbol: Optional[str] = None,
    event_id: Optional[str] = None,
    limit: int = 20,
    cursor: Optional[str] = None,
) -> Dict[str, Any]:
    norm_sym = normalize_symbol(symbol) if symbol and symbol.strip() else None
    return list_journal_docs(
        user_id=user_id,
        symbol=norm_sym,
        event_id=event_id.strip() if event_id and event_id.strip() else None,
        limit=limit,
        cursor=cursor,
    )
