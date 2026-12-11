from typing import Optional
from pydantic import Field

from app.models.auth import OutputModel, StrictModel


class JournalCreateRequest(StrictModel):
    title: str = Field(..., min_length=2, max_length=160)
    hypothesis: str = Field(..., min_length=2, max_length=5000)
    expected_outcome: str = Field(..., min_length=2, max_length=5000)
    reason_for_decision: str = Field(default="", max_length=5000)
    risk_note: str = Field(default="", max_length=5000)
    actual_observation: str = Field(default="", max_length=5000)
    comparison_with_expectation: str = Field(default="", max_length=5000)
    lessons_learned: str = Field(default="", max_length=5000)
    alternative_actions: str = Field(default="", max_length=5000)
    related_event_id: Optional[str] = Field(default=None, max_length=64)
    instrument_symbol: Optional[str] = Field(default=None, max_length=32)
    replay_session_id: Optional[str] = Field(default=None, max_length=64)


class JournalUpdateRequest(StrictModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=160)
    hypothesis: Optional[str] = Field(default=None, min_length=2, max_length=5000)
    expected_outcome: Optional[str] = Field(default=None, min_length=2, max_length=5000)
    reason_for_decision: Optional[str] = Field(default=None, max_length=5000)
    risk_note: Optional[str] = Field(default=None, max_length=5000)
    actual_observation: Optional[str] = Field(default=None, max_length=5000)
    comparison_with_expectation: Optional[str] = Field(default=None, max_length=5000)
    lessons_learned: Optional[str] = Field(default=None, max_length=5000)
    alternative_actions: Optional[str] = Field(default=None, max_length=5000)
    related_event_id: Optional[str] = Field(default=None, max_length=64)
    instrument_symbol: Optional[str] = Field(default=None, max_length=32)
    replay_session_id: Optional[str] = Field(default=None, max_length=64)


class JournalEntryOut(OutputModel):
    id: str
    user_id: str
    title: str
    hypothesis: str
    expected_outcome: str
    reason_for_decision: str
    risk_note: str
    actual_observation: str
    comparison_with_expectation: str
    lessons_learned: str
    alternative_actions: str
    related_event_id: Optional[str] = None
    instrument_symbol: Optional[str] = None
    replay_session_id: Optional[str] = None
    created_at: str
    updated_at: str
