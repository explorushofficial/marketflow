from typing import List, Literal, Optional
from pydantic import Field

from app.models.auth import StrictModel


class InstrumentCreateRequest(StrictModel):
    symbol: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=120)
    exchange: str = Field(default="NSE", min_length=2, max_length=16)
    instrument_type: Literal["equity", "index", "sector_index"] = "equity"
    sector: Optional[str] = Field(default=None, max_length=60)
    is_active: bool = True


class InstrumentUpdateRequest(StrictModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    sector: Optional[str] = Field(default=None, max_length=60)
    is_active: Optional[bool] = None


class InstrumentOut(StrictModel):
    id: str
    symbol: str
    name: str
    exchange: str
    instrument_type: Literal["equity", "index", "sector_index"]
    sector: Optional[str] = None
    is_active: bool
    first_date: Optional[str] = None
    last_date: Optional[str] = None
    row_count: int = 0
    created_at: str
    updated_at: str


class InstrumentCoverageOut(StrictModel):
    symbol: str
    name: str
    instrument_type: str
    is_active: bool
    first_date: Optional[str] = None
    last_date: Optional[str] = None
    row_count: int = 0
    missing_business_days_count: int = 0
    sample_missing_business_days: List[str] = Field(default_factory=list)
    coverage_note: str = "Missing weekdays are informational only (NSE trading holidays vary by year)."


class InvalidRowSample(StrictModel):
    row_number: int
    raw_date: str
    reason: str


class ImportBatchOut(StrictModel):
    id: str
    instrument_symbol: str
    filename: str
    source_name: str
    source_url: str
    adjustment_basis: Literal["raw", "adjusted"]
    dry_run: bool
    status: Literal["previewed", "completed", "failed"]
    total_rows: int
    new_rows: int
    updated_rows: int
    duplicate_rows: int
    invalid_rows: int
    invalid_row_samples: List[InvalidRowSample] = Field(default_factory=list)
    imported_by: str
    created_at: str
