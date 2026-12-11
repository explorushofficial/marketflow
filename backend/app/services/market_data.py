from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

from app.repositories.instruments_repo import get_instrument
from app.repositories.price_series_repo import get_year_bucket, list_year_buckets_for_symbol


def get_price_rows(
    symbol: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], str]:
    """
    Load sorted OHLCV rows for `symbol`, optionally bounded by [start_date, end_date].
    Reads only the relevant yearly buckets (1-3 reads) and uses LRU cache.
    Returns (rows, adjustment_basis).
    """
    if start_date and end_date:
        y_start = int(start_date[:4])
        y_end = int(end_date[:4])
        buckets = []
        for y in range(y_start, y_end + 1):
            b = get_year_bucket(symbol, y)
            if b:
                buckets.append(b)
    else:
        inst = get_instrument(symbol)
        if inst and inst.get("first_date") and inst.get("last_date"):
            y_start = int(str(inst["first_date"])[:4])
            y_end = int(str(inst["last_date"])[:4])
            buckets = []
            for y in range(y_start, y_end + 1):
                b = get_year_bucket(symbol, y)
                if b:
                    buckets.append(b)
        else:
            buckets = list_year_buckets_for_symbol(symbol)

    if not buckets:
        return [], "raw"

    bases = {str(b.get("adjustment_basis") or "raw") for b in buckets}
    if len(bases) == 1:
        basis = next(iter(bases))
    else:
        basis = "mixed"

    rows: List[Dict[str, Any]] = []
    for b in buckets:
        for r in b.get("rows") or []:
            d = str(r["d"])
            if start_date and d < start_date:
                continue
            if end_date and d > end_date:
                continue
            rows.append(r)

    rows.sort(key=lambda r: str(r["d"]))
    return rows, basis


def compute_missing_business_days(
    rows: List[Dict[str, Any]], max_samples: int = 20
) -> Tuple[int, List[str]]:
    if len(rows) < 2:
        return 0, []
    present = {str(r["d"]) for r in rows}
    start = date.fromisoformat(str(rows[0]["d"]))
    end = date.fromisoformat(str(rows[-1]["d"]))
    missing: List[str] = []
    cur = start
    total_missing = 0
    while cur <= end:
        if cur.weekday() < 5:
            iso = cur.isoformat()
            if iso not in present:
                total_missing += 1
                if len(missing) < max_samples:
                    missing.append(iso)
        cur += timedelta(days=1)
    return total_missing, missing
