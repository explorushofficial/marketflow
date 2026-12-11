import math
from typing import Any, Dict, List

import pytest

from app.services.analytics import compute_event_impact


def _row(d: str, c: float, v: int = 1000, adj: float | None = None) -> Dict[str, Any]:
    return {"d": d, "o": c, "h": c, "l": c, "c": c, "v": v, "adj": adj}


def test_hand_calculated_returns_ar_car_and_volatility():
    # 5 sessions: offsets -2, -1, 0, +1, +2 (plus 1 prior session for day -2 return = 6 rows)
    # Using adjusted_close when present
    stock_rows: List[Dict[str, Any]] = [
        _row("2025-01-01", 100.0, 1000, 100.0),
        _row("2025-01-02", 110.0, 1000, 110.0),  # offset -2: R = +0.10
        _row("2025-01-03", 121.0, 1000, 121.0),  # offset -1: R = +0.10
        _row("2025-01-06", 133.1, 2500, 133.1),  # offset  0: R = +0.10
        _row("2025-01-07", 119.79, 1000, 119.79),  # offset +1: R = -0.10
        _row("2025-01-08", 131.769, 1000, 131.769),  # offset +2: R = +0.10
    ]
    bench_rows: List[Dict[str, Any]] = [
        _row("2025-01-01", 1000.0, 10000),
        _row("2025-01-02", 1020.0, 10000),  # R = +0.02 -> AR = +0.08
        _row("2025-01-03", 1040.4, 10000),  # R = +0.02 -> AR = +0.08
        _row("2025-01-06", 1061.208, 10000),  # R = +0.02 -> AR = +0.08
        # Intentionally omit 2025-01-07 in benchmark to test misaligned date exclusion!
        _row("2025-01-08", 1082.43216, 10000),  # R over 2025-01-06->08 = +0.02 -> AR = +0.08
    ]

    res = compute_event_impact(
        stock_symbol="RELIANCE",
        benchmark_symbol="NIFTY 50",
        anchor_trading_date="2025-01-04",  # Saturday -> snaps forward to 2025-01-06!
        window=2,
        stock_rows=stock_rows,
        benchmark_rows=bench_rows,
    )

    assert res["effective_anchor_date"] == "2025-01-06"
    assert res["truncated_window"] is False
    assert res["pre_sessions_count"] == 2
    assert res["post_sessions_count"] == 2
    assert res["excluded_paired_observations"] == 1
    assert res["price_field_used"] == "adjusted_close"

    # Market-adjusted CAR: 4 paired dates * 0.08 = 0.32
    assert res["metrics"]["market_adjusted_car"] == pytest.approx(0.32, abs=1e-5)

    # Stock cumulative return from offset -2 (110.0) to +2 (131.769): 131.769/110 - 1 = 0.1979
    assert res["metrics"]["stock_cumulative_return"] == pytest.approx(0.1979, abs=1e-4)

    # Relative volume: fewer than 20 prior rows -> None with reason
    assert res["metrics"]["relative_volume"] is None
    assert res["metrics"]["relative_volume_reason"] == "Insufficient prior data"

    # Pre-event has only 2 returns (-2, -1) -> < 3 -> volatility is None
    assert res["metrics"]["pre_volatility_daily"] is None
    assert res["metrics"]["post_volatility_daily"] is not None
    # Post returns = [+0.10, -0.10, +0.10], sample std ddof=1 = sqrt(((0.1-1/30)^2 + (-0.1-1/30)^2 + (0.1-1/30)^2)/2)
    expected_std = math.sqrt(((0.1 - 1 / 30) ** 2 * 2 + (-0.1 - 1 / 30) ** 2) / 2)
    assert res["metrics"]["post_volatility_daily"] == pytest.approx(expected_std, abs=1e-5)
    assert res["metrics"]["post_volatility_annualised"] == pytest.approx(
        expected_std * math.sqrt(252.0), abs=1e-5
    )


def test_relative_volume_with_20_prior_sessions_and_zero_nan_safety():
    stock_rows: List[Dict[str, Any]] = []
    bench_rows: List[Dict[str, Any]] = []
    # 25 sessions: indices 0..19 (20 prior sessions before day 0 at index 20), plus 4 post
    for i in range(25):
        d = f"2025-01-{i + 1:02d}"
        vol = 1000 if i != 20 else 2500
        # Inject an invalid non-positive row at index 23 to verify NaN/zero guard
        c = 100.0 + i if i != 23 else 0.0
        stock_rows.append(_row(d, c, vol))
        bench_rows.append(_row(d, 1000.0 + i * 5, 10000))

    res = compute_event_impact(
        stock_symbol="TCS",
        benchmark_symbol="NIFTY 50",
        anchor_trading_date="2025-01-21",
        window=5,
        stock_rows=stock_rows,
        benchmark_rows=bench_rows,
    )
    assert res["missing_data_count"] == 1
    assert res["truncated_window"] is True  # only 3 post sessions remain after dropping invalid row
    assert res["metrics"]["relative_volume"] == pytest.approx(2.5, abs=1e-4)
    assert res["metrics"]["relative_volume_reason"] is None
    # Ensure no NaN or Infinity anywhere
    for val in res["series"]["stock_returns"] + res["series"]["abnormal_returns"]:
        if val is not None:
            assert math.isfinite(val)
