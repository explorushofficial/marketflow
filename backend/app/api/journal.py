from typing import Optional

from fastapi import APIRouter, Depends, Query

from app.core.security import CurrentUser, enforce_write_rate_limit, get_current_user
from app.models.journal import (
    JournalCreateRequest,
    JournalEntryOut,
    JournalUpdateRequest,
)
from app.services.journal import (
    create_journal_entry,
    get_journal_entry_with_context,
    list_user_journal,
    remove_journal_entry,
    update_journal_entry,
)

router = APIRouter(prefix="/api/journal", tags=["journal"])


@router.get("")
def list_entries(
    symbol: Optional[str] = Query(default=None, max_length=32),
    event_id: Optional[str] = Query(default=None, max_length=64),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: Optional[str] = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    res = list_user_journal(
        user_id=user.uid, symbol=symbol, event_id=event_id, limit=limit, cursor=cursor
    )
    return {
        "items": [JournalEntryOut(**item).model_dump() for item in res["items"]],
        "next_cursor": res["next_cursor"],
    }


@router.post("", response_model=JournalEntryOut)
def create_entry(
    payload: JournalCreateRequest,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> JournalEntryOut:
    doc = create_journal_entry(user.uid, payload)
    return JournalEntryOut(**doc)


@router.get("/{entry_id}")
def get_entry(
    entry_id: str,
    user: CurrentUser = Depends(get_current_user),
) -> dict:
    ctx = get_journal_entry_with_context(entry_id, user.uid)
    return {
        "entry": JournalEntryOut(**ctx["entry"]).model_dump(),
        "linked_replay": ctx["linked_replay"],
    }


@router.patch("/{entry_id}", response_model=JournalEntryOut)
def patch_entry(
    entry_id: str,
    payload: JournalUpdateRequest,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> JournalEntryOut:
    doc = update_journal_entry(entry_id, user.uid, payload)
    return JournalEntryOut(**doc)


@router.delete("/{entry_id}")
def delete_entry(
    entry_id: str,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> dict:
    remove_journal_entry(entry_id, user.uid)
    return {"deleted": True, "id": entry_id}
