import csv
import io
import math
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import get_settings
from app.core.errors import AppError
from app.repositories.instruments_repo import (
    get_instrument,
    normalize_symbol,
    update_instrument_coverage,
)
from app.repositories.meta_repo import update_dataset_stats
from app.repositories.price_series_repo import (
    get_year_bucket,
    list_year_buckets_for_symbol,
    merge_year_bucket_rows,
    price_cache,
    save_import_batch,
)

IST_OFFSET = timezone(timedelta(hours=5, minutes=30))

COLUMN_ALIASES: Dict[str, Tuple[str, ...]] = {
    "date": ("date", "timestamp", "trading_date", "dt", "trade_date"),
    "open": ("open", "open_price", "o", "openprice"),
    "high": ("high", "high_price", "h", "highprice"),
    "low": ("low", "low_price", "l", "lowprice"),
    "close": ("close", "close_price", "c", "closeprice", "ltp"),
    "volume": (
        "volume",
        "vol",
        "total_traded_quantity",
        "tottrdqty",
        "shares_traded",
        "v",
        "qty",
    ),
    "adjusted_close": ("adj close", "adj_close", "adjusted_close", "adjclose", "adj"),
}

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%d-%b-%Y",
    "%d-%B-%Y",
    "%Y/%m/%d",
    "%d %b %Y",
)

MAX_INVALID_SAMPLES = 50


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today_ist_iso() -> str:
    return datetime.now(IST_OFFSET).date().isoformat()


def _parse_date(raw: str) -> Optional[str]:
    text = raw.strip()
    if not text:
        return None
    # Strip ISO time suffix if present (e.g. 2025-01-15T00:00:00)
    if "T" in text and len(text) >= 10:
        text = text.split("T", 1)[0]
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _parse_positive_float(raw: str) -> Optional[float]:
    cleaned = raw.strip().replace(",", "")
    if not cleaned:
        return None
    try:
        val = float(cleaned)
    except ValueError:
        return None
    if not math.isfinite(val) or val <= 0:
        return None
    return round(val, 4)


def _parse_non_negative_int(raw: str) -> Optional[int]:
    cleaned = raw.strip().replace(",", "")
    if not cleaned:
        return None
    try:
        val = float(cleaned)
    except ValueError:
        return None
    if not math.isfinite(val) or val < 0 or not val.is_integer():
        return None
    return int(val)


def _resolve_columns(headers: List[str]) -> Dict[str, str]:
    normalized_map = {" ".join(h.strip().lower().replace("_", " ").split()): h for h in headers}
    raw_lower_map = {h.strip().lower(): h for h in headers}

    resolved: Dict[str, str] = {}
    for canonical, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            if alias in raw_lower_map:
                resolved[canonical] = raw_lower_map[alias]
                break
            norm_alias = " ".join(alias.replace("_", " ").split())
            if norm_alias in normalized_map:
                resolved[canonical] = normalized_map[norm_alias]
                break

    required = ("date", "open", "high", "low", "close", "volume")
    missing = [col for col in required if col not in resolved]
    if missing:
        raise AppError(
            "MISSING_CSV_COLUMNS",
            f"CSV is missing required columns: {', '.join(missing)}.",
            status_code=422,
            details={"missing_columns": missing, "found_headers": headers},
        )
    return resolved


def validate_source_url(url: str) -> str:
    cleaned = url.strip()
    if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
        raise AppError(
            "INVALID_SOURCE_URL",
            "Source URL must start with https:// or http://.",
            status_code=422,
        )
    return cleaned


def process_csv_import(
    *,
    raw_bytes: bytes,
    filename: str,
    symbol: str,
    source_name: str,
    source_url: str,
    adjustment_basis: str,
    dry_run: bool,
    imported_by: str,
) -> Dict[str, Any]:
    settings = get_settings()
    if len(raw_bytes) == 0:
        raise AppError("EMPTY_FILE", "Uploaded CSV file is empty.", status_code=422)
    if len(raw_bytes) > settings.max_csv_upload_bytes:
        raise AppError(
            "FILE_TOO_LARGE",
            f"CSV file exceeds the {settings.max_csv_upload_bytes // (1024 * 1024)} MB limit.",
            status_code=413,
            details={"max_bytes": settings.max_csv_upload_bytes, "received_bytes": len(raw_bytes)},
        )

    norm_sym = normalize_symbol(symbol)
    inst = get_instrument(norm_sym)
    if not inst:
        raise AppError(
            "NOT_FOUND",
            f"Instrument '{norm_sym}' does not exist. Create or seed it before importing.",
            status_code=404,
        )

    cleaned_url = validate_source_url(source_url)
    cleaned_source_name = source_name.strip()
    if not cleaned_source_name:
        raise AppError("VALIDATION_ERROR", "source_name is required.", status_code=422)

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = raw_bytes.decode("latin-1")
        except UnicodeDecodeError:
            raise AppError("INVALID_ENCODING", "Unable to decode CSV as UTF-8 or Latin-1.", status_code=422)

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise AppError("INVALID_CSV", "CSV header row is missing.", status_code=422)

    col_map = _resolve_columns(list(reader.fieldnames))
    today_iso = _today_ist_iso()

    total_rows = 0
    invalid_rows = 0
    invalid_samples: List[Dict[str, Any]] = []
    valid_rows_by_date: Dict[str, Dict[str, Any]] = {}

    def _record_invalid(row_num: int, raw_dt: str, reason: str) -> None:
        nonlocal invalid_rows
        invalid_rows += 1
        if len(invalid_samples) < MAX_INVALID_SAMPLES:
            invalid_samples.append(
                {"row_number": row_num, "raw_date": raw_dt[:40], "reason": reason}
            )

    for idx, row in enumerate(reader, start=2):
        total_rows += 1
        raw_date = str(row.get(col_map["date"]) or "").strip()
        iso_date = _parse_date(raw_date)
        if not iso_date:
            _record_invalid(idx, raw_date, "Invalid or unparseable date format.")
            continue
        if iso_date > today_iso:
            _record_invalid(idx, raw_date, f"Future date ({iso_date}) is not permitted.")
            continue
        if iso_date in valid_rows_by_date:
            _record_invalid(idx, raw_date, f"Duplicate date {iso_date} within CSV file.")
            continue

        o = _parse_positive_float(str(row.get(col_map["open"]) or ""))
        h = _parse_positive_float(str(row.get(col_map["high"]) or ""))
        l = _parse_positive_float(str(row.get(col_map["low"]) or ""))
        c = _parse_positive_float(str(row.get(col_map["close"]) or ""))
        v = _parse_non_negative_int(str(row.get(col_map["volume"]) or ""))

        if o is None or h is None or l is None or c is None:
            _record_invalid(idx, raw_date, "OHLC prices must be positive finite numbers.")
            continue
        if v is None:
            _record_invalid(idx, raw_date, "Volume must be a non-negative integer.")
            continue
        if l > h or not (l <= o <= h) or not (l <= c <= h):
            _record_invalid(
                idx,
                raw_date,
                "OHLC invariant failed: requires low <= open/close <= high.",
            )
            continue

        adj_val: Optional[float] = None
        if "adjusted_close" in col_map:
            raw_adj = str(row.get(col_map["adjusted_close"]) or "").strip()
            if raw_adj:
                adj_val = _parse_positive_float(raw_adj)
                if adj_val is None:
                    _record_invalid(idx, raw_date, "Adjusted close must be a positive number.")
                    continue

        valid_rows_by_date[iso_date] = {
            "d": iso_date,
            "o": o,
            "h": h,
            "l": l,
            "c": c,
            "v": v,
            "adj": adj_val,
        }

    if total_rows == 0:
        raise AppError("EMPTY_CSV", "CSV contains headers but zero data rows.", status_code=422)

    by_year: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    for d in sorted(valid_rows_by_date.keys()):
        by_year[int(d[:4])].append(valid_rows_by_date[d])

    batch_id = f"batch_{uuid.uuid4().hex[:12]}"
    new_rows = 0
    updated_rows = 0
    duplicate_rows = 0

    if dry_run:
        for year, rows_in_year in by_year.items():
            bucket = get_year_bucket(norm_sym, year, use_cache=False)
            existing_by_date = {str(r["d"]): r for r in (bucket.get("rows") or [])} if bucket else {}
            for r in rows_in_year:
                d = str(r["d"])
                if d not in existing_by_date:
                    new_rows += 1
                else:
                    prev = existing_by_date[d]
                    if (
                        prev.get("o") == r.get("o")
                        and prev.get("h") == r.get("h")
                        and prev.get("l") == r.get("l")
                        and prev.get("c") == r.get("c")
                        and prev.get("v") == r.get("v")
                        and prev.get("adj") == r.get("adj")
                    ):
                        duplicate_rows += 1
                    else:
                        updated_rows += 1
    else:
        for year, rows_in_year in sorted(by_year.items()):
            n_cnt, u_cnt, dup_cnt, _, _, _ = merge_year_bucket_rows(
                instrument_id=inst["id"],
                symbol=norm_sym,
                year=year,
                incoming_rows=rows_in_year,
                adjustment_basis=adjustment_basis,
                source_name=cleaned_source_name,
                source_url=cleaned_url,
                import_batch_id=batch_id,
            )
            new_rows += n_cnt
            updated_rows += u_cnt
            duplicate_rows += dup_cnt

        price_cache.invalidate_symbol(norm_sym)
        # Recompute instrument coverage from its year buckets (1-3 reads)
        all_buckets = list_year_buckets_for_symbol(norm_sym)
        inst_first: Optional[str] = None
        inst_last: Optional[str] = None
        inst_rows = 0
        for b in all_buckets:
            inst_rows += int(b.get("row_count", 0))
            b_first = b.get("first_date")
            b_last = b.get("last_date")
            if b_first and (not inst_first or b_first < inst_first):
                inst_first = b_first
            if b_last and (not inst_last or b_last > inst_last):
                inst_last = b_last

        update_instrument_coverage(
            norm_sym,
            first_date=inst_first,
            last_date=inst_last,
            row_count=inst_rows,
        )
        update_dataset_stats(
            price_rows_delta=new_rows,
            candidate_as_of_date=inst_last,
        )

    batch_doc = {
        "id": batch_id,
        "instrument_symbol": norm_sym,
        "filename": filename[:120],
        "source_name": cleaned_source_name[:120],
        "source_url": cleaned_url[:500],
        "adjustment_basis": adjustment_basis,
        "dry_run": dry_run,
        "status": "previewed" if dry_run else "completed",
        "total_rows": total_rows,
        "new_rows": new_rows,
        "updated_rows": updated_rows,
        "duplicate_rows": duplicate_rows,
        "invalid_rows": invalid_rows,
        "invalid_row_samples": invalid_samples,
        "imported_by": imported_by,
        "created_at": _now_iso(),
    }
    save_import_batch(batch_doc)
    return batch_doc
