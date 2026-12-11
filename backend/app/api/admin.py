from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile

from app.core.quota import quota_tracker
from app.core.security import CurrentUser, enforce_write_rate_limit, require_admin
from app.models.events import (
    AnchorProposalRequest,
    EditorialStatus,
    EventCreateRequest,
    EventOut,
    EventPublishRequest,
    EventRejectRequest,
    EventUpdateRequest,
)
from app.models.instruments import (
    ImportBatchOut,
    InstrumentCoverageOut,
    InstrumentCreateRequest,
    InstrumentOut,
    InstrumentUpdateRequest,
)
from app.repositories.events_repo import list_events
from app.repositories.instruments_repo import (
    create_instrument,
    list_instruments,
    update_instrument,
)
from app.repositories.price_series_repo import list_import_batches
from app.services.csv_import import process_csv_import
from app.services.events import (
    create_event,
    edit_event,
    propose_anchor_trading_date,
    publish_event,
    reject_event,
    submit_event_for_review,
)
from app.services.market_data import compute_missing_business_days, get_price_rows

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.post("/instruments", response_model=InstrumentOut)
def admin_create_instrument(
    payload: InstrumentCreateRequest,
    _admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> InstrumentOut:
    doc = create_instrument(
        symbol=payload.symbol,
        name=payload.name,
        exchange=payload.exchange,
        instrument_type=payload.instrument_type,
        sector=payload.sector,
        is_active=payload.is_active,
    )
    return InstrumentOut(**doc)


@router.patch("/instruments/{symbol}", response_model=InstrumentOut)
def admin_update_instrument(
    symbol: str,
    payload: InstrumentUpdateRequest,
    _admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> InstrumentOut:
    doc = update_instrument(
        symbol,
        name=payload.name,
        sector=payload.sector,
        is_active=payload.is_active,
    )
    return InstrumentOut(**doc)


@router.post("/imports", response_model=ImportBatchOut)
async def admin_import_csv(
    symbol: str = Form(..., min_length=1, max_length=32),
    source_name: str = Form(..., min_length=1, max_length=120),
    source_url: str = Form(..., min_length=8, max_length=500),
    adjustment_basis: Literal["raw", "adjusted"] = Form("raw"),
    dry_run: bool = Form(True),
    file: UploadFile = File(...),
    admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> ImportBatchOut:
    raw_bytes = await file.read()
    batch = process_csv_import(
        raw_bytes=raw_bytes,
        filename=file.filename or "upload.csv",
        symbol=symbol,
        source_name=source_name,
        source_url=source_url,
        adjustment_basis=adjustment_basis,
        dry_run=dry_run,
        imported_by=admin.uid,
    )
    return ImportBatchOut(**batch)


@router.get("/imports")
def admin_list_imports(
    limit: int = Query(default=20, ge=1, le=50),
    cursor: Optional[str] = Query(default=None),
    _admin: CurrentUser = Depends(require_admin),
) -> dict:
    return list_import_batches(limit=limit, cursor=cursor)


@router.get("/coverage", response_model=List[InstrumentCoverageOut])
def admin_coverage(_admin: CurrentUser = Depends(require_admin)) -> List[InstrumentCoverageOut]:
    instruments = list_instruments(include_inactive=True)
    result: List[InstrumentCoverageOut] = []
    for inst in instruments:
        rows, _ = get_price_rows(inst["symbol"])
        missing_count, samples = compute_missing_business_days(rows)
        result.append(
            InstrumentCoverageOut(
                symbol=inst["symbol"],
                name=inst["name"],
                instrument_type=inst["instrument_type"],
                is_active=bool(inst.get("is_active", True)),
                first_date=inst.get("first_date"),
                last_date=inst.get("last_date"),
                row_count=int(inst.get("row_count", 0)),
                missing_business_days_count=missing_count,
                sample_missing_business_days=samples,
            )
        )
    return result


@router.get("/quota-estimate")
def admin_quota_estimate(_admin: CurrentUser = Depends(require_admin)) -> dict:
    return quota_tracker.snapshot()


@router.get("/events")
def admin_list_events(
    editorial_status: Optional[EditorialStatus] = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: Optional[str] = Query(default=None),
    _admin: CurrentUser = Depends(require_admin),
) -> dict:
    res = list_events(
        editorial_status=editorial_status,
        sort="date_desc",
        limit=limit,
        cursor=cursor,
    )
    return {
        "items": [EventOut(**item).model_dump() for item in res["items"]],
        "next_cursor": res["next_cursor"],
    }


@router.post("/events/propose-anchor")
def admin_propose_anchor(
    payload: AnchorProposalRequest,
    _admin: CurrentUser = Depends(require_admin),
) -> dict:
    proposed, source, reason = propose_anchor_trading_date(
        event_date=payload.event_date,
        event_time_ist=payload.event_time_ist,
        symbol=payload.symbol,
    )
    return {
        "anchor_trading_date": proposed,
        "calendar_source": source,
        "reason": reason,
    }


@router.post("/events", response_model=EventOut)
def admin_create_event(
    payload: EventCreateRequest,
    admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> EventOut:
    doc = create_event(payload, created_by=admin.uid)
    return EventOut(**doc)


@router.patch("/events/{event_id}", response_model=EventOut)
def admin_edit_event(
    event_id: str,
    payload: EventUpdateRequest,
    _admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> EventOut:
    doc = edit_event(event_id, payload)
    return EventOut(**doc)


@router.post("/events/{event_id}/submit", response_model=EventOut)
def admin_submit_event(
    event_id: str,
    _admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> EventOut:
    doc = submit_event_for_review(event_id)
    return EventOut(**doc)


@router.post("/events/{event_id}/publish", response_model=EventOut)
def admin_publish_event(
    event_id: str,
    payload: EventPublishRequest,
    admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> EventOut:
    doc = publish_event(event_id, payload, reviewer_uid=admin.uid)
    return EventOut(**doc)


@router.post("/events/{event_id}/reject", response_model=EventOut)
def admin_reject_event(
    event_id: str,
    payload: EventRejectRequest,
    admin: CurrentUser = Depends(require_admin),
    _rate: CurrentUser = Depends(enforce_write_rate_limit),
) -> EventOut:
    doc = reject_event(event_id, payload, reviewer_uid=admin.uid)
    return EventOut(**doc)
