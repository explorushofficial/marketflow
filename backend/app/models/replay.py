from typing import Literal, Optional
from pydantic import Field, field_validator

from app.models.auth import OutputModel, StrictModel


def _validate_iso_date(v: str) -> str:
    cleaned = v.strip()
    if len(cleaned) != 10 or cleaned[4] != "-" or cleaned[7] != "-":
        raise ValueError("Date must be YYYY-MM-DD.")
    from datetime import date

    date.fromisoformat(cleaned)
    return cleaned


class ReplaySessionCreateRequest(StrictModel):
    symbol: str = Field(..., min_length=1, max_length=32)
    start_date: str
    benchmark_symbol: str = Field(default="NIFTY 50", min_length=1, max_length=32)
    event_id: Optional[str] = Field(default=None, max_length=64)
    starting_capital: float = Field(default=100000.0, ge=1000.0, le=100000000.0)

    @field_validator("start_date")
    @classmethod
    def check_start_date(cls, v: str) -> str:
        return _validate_iso_date(v)


class ReplayOrderCreateRequest(StrictModel):
    side: Literal["BUY", "SELL"]
    quantity: int = Field(..., ge=1, le=1000000)


class ReplayAdvanceRequest(StrictModel):
    expected_version: Optional[int] = Field(default=None, ge=1)


class ReplaySessionListItem(OutputModel):
    id: str
    symbol: str
    benchmark_symbol: str
    event_id: Optional[str] = None
    start_date: str
    current_visible_date: str
    end_date: Optional[str] = None
    status: Literal["active", "completed", "abandoned"]
    version: int
    starting_capital: float
    cash: float
    held_qty: int
    completed_trades: int
    max_drawdown_pct: float
    created_at: str
    updated_at: str
