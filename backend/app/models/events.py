from typing import List, Literal, Optional
from pydantic import Field, field_validator

from app.models.auth import OutputModel, StrictModel

EventCategory = Literal[
    "monetary_policy",
    "fiscal_policy",
    "election",
    "earnings",
    "regulatory",
    "corporate_action",
    "macro",
]

EditorialStatus = Literal["draft", "in_review", "published", "rejected"]


def _validate_iso_date(v: str) -> str:
    cleaned = v.strip()
    if len(cleaned) != 10 or cleaned[4] != "-" or cleaned[7] != "-":
        raise ValueError("Date must be YYYY-MM-DD.")
    from datetime import date

    date.fromisoformat(cleaned)
    return cleaned


class EventCreateRequest(StrictModel):
    title: str = Field(..., min_length=3, max_length=160)
    category: EventCategory
    description: str = Field(..., min_length=10, max_length=3000)
    event_date: str
    event_time_ist: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    anchor_trading_date: Optional[str] = None
    anchor_override_note: Optional[str] = Field(default=None, max_length=300)
    related_symbols: List[str] = Field(default_factory=list, max_length=20)
    source_name: str = Field(default="", max_length=120)
    source_url: str = Field(default="", max_length=500)

    @field_validator("event_date")
    @classmethod
    def check_event_date(cls, v: str) -> str:
        return _validate_iso_date(v)

    @field_validator("anchor_trading_date")
    @classmethod
    def check_anchor_date(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        return _validate_iso_date(v)


class EventUpdateRequest(StrictModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=160)
    category: Optional[EventCategory] = None
    description: Optional[str] = Field(default=None, min_length=10, max_length=3000)
    event_date: Optional[str] = None
    event_time_ist: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    anchor_trading_date: Optional[str] = None
    anchor_override_note: Optional[str] = Field(default=None, max_length=300)
    related_symbols: Optional[List[str]] = Field(default=None, max_length=20)
    source_name: Optional[str] = Field(default=None, max_length=120)
    source_url: Optional[str] = Field(default=None, max_length=500)

    @field_validator("event_date")
    @classmethod
    def check_event_date(cls, v: Optional[str]) -> Optional[str]:
        return _validate_iso_date(v) if v is not None else None

    @field_validator("anchor_trading_date")
    @classmethod
    def check_anchor_date(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        return _validate_iso_date(v)


class EventPublishRequest(StrictModel):
    verified_against_source: bool
    review_note: Optional[str] = Field(default=None, max_length=500)


class EventRejectRequest(StrictModel):
    review_note: str = Field(..., min_length=3, max_length=500)


class AnchorProposalRequest(StrictModel):
    event_date: str
    event_time_ist: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    symbol: str = Field(default="NIFTY 50", max_length=32)

    @field_validator("event_date")
    @classmethod
    def check_event_date(cls, v: str) -> str:
        return _validate_iso_date(v)


class EventOut(OutputModel):
    id: str
    title: str
    category: EventCategory
    description: str
    event_date: str
    event_time_ist: Optional[str] = None
    anchor_trading_date: str
    anchor_override_note: Optional[str] = None
    related_symbols: List[str] = Field(default_factory=list)
    source_name: str
    source_url: str
    editorial_status: EditorialStatus
    verified_against_source: bool = False
    reviewed_by: Optional[str] = None
    review_note: Optional[str] = None
    published_at: Optional[str] = None
    created_by: str
    created_at: str
    updated_at: str
