import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd


def _clean_float(val: Any, decimals: int = 6) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    return round(f, decimals)


def _extract_price(row: Dict[str, Any]) -> Tuple[Optional[float], str]:
    adj = row.get("adj")
    if adj is not None:
        try:
            f = float(adj)
            if math.isfinite(f) and f > 0:
                return f, "adjusted_close"
        except (TypeError, ValueError):
            pass
    c = row.get("c")
    try:
        f = float(c)
        if math.isfinite(f) and f > 0:
            return f, "close"
    except (TypeError, ValueError):
        pass
    return None, "close"


def _compute_return_series(rows: List[Dict[str, Any]]) -> Tuple[pd.DataFrame, int, str]:
    """
    Build a date-indexed DataFrame with price, volume, and daily simple return R[t] = P[t]/P[t-1] - 1.
    Returns (df, missing_or_invalid_price_count, price_field_summary).
    """
    records = []
    invalid_count = 0
    used_fields = set()
    for r in rows:
        p, field = _extract_price(r)
        if p is None:
            invalid_count += 1
            continue
        used_fields.add(field)
        vol = r.get("v")
        try:
            v_val = int(vol) if vol is not None and math.isfinite(float(vol)) and float(vol) >= 0 else None
        except (TypeError, ValueError):
            v_val = None
        records.append({"d": str(r["d"]), "price": p, "volume": v_val})

    if not records:
        return pd.DataFrame(columns=["d", "price", "volume", "ret"]), invalid_count, "close"

    df = pd.DataFrame(records).drop_duplicates(subset=["d"]).sort_values("d").reset_index(drop=True)
    df["prev_price"] = df["price"].shift(1)
    df["ret"] = np.where(
        (df["prev_price"] > 0) & (df["price"] > 0),
        (df["price"] / df["prev_price"]) - 1.0,
        np.nan,
    )
    if used_fields == {"adjusted_close"}:
        field_summary = "adjusted_close"
    elif used_fields == {"close"}:
        field_summary = "close"
    else:
        field_summary = "adjusted_close_with_close_fallback"
    return df, invalid_count, field_summary


def _generate_insights(
    *,
    stock_symbol: str,
    benchmark_symbol: str,
    window: int,
    metrics: Dict[str, Any],
    truncated_window: bool,
    overlapping_count: int,
) -> List[Dict[str, str]]:
    insights: List[Dict[str, str]] = []

    diff_pp = metrics.get("return_difference_pp")
    car = metrics.get("market_adjusted_car")
    if diff_pp is not None and car is not None:
        direction = "outperformed" if diff_pp > 0 else "underperformed" if diff_pp < 0 else "matched"
        insights.append(
            {
                "rule_id": "RELATIVE_CUMULATIVE_PERFORMANCE",
                "text": (
                    f"Over the [-{window}, +{window}] trading-session window, {stock_symbol} "
                    f"{direction} {benchmark_symbol} by {diff_pp:+.2f} percentage points "
                    f"(market-adjusted CAR: {car * 100:+.2f}%)."
                ),
            }
        )

    rel_vol = metrics.get("relative_volume")
    if rel_vol is not None:
        if rel_vol >= 1.5:
            desc = "was notably elevated compared to"
        elif rel_vol <= 0.7:
            desc = "was subdued compared to"
        else:
            desc = "was near"
        insights.append(
            {
                "rule_id": "DAY0_VOLUME_REGIME",
                "text": (
                    f"Day 0 trading volume ({rel_vol:.2f}x) {desc} the trailing 20-session average."
                ),
            }
        )
    else:
        insights.append(
            {
                "rule_id": "DAY0_VOLUME_INSUFFICIENT",
                "text": "Day 0 relative volume could not be computed because fewer than 20 prior sessions were available.",
            }
        )

    pre_vol = metrics.get("pre_volatility_annualised")
    post_vol = metrics.get("post_volatility_annualised")
    if pre_vol is not None and post_vol is not None:
        if post_vol > pre_vol * 1.15:
            change = "was higher after Day 0 than before Day 0"
        elif post_vol < pre_vol * 0.85:
            change = "was lower after Day 0 than before Day 0"
        else:
            change = "remained broadly similar across the pre- and post-event subwindows"
        insights.append(
            {
                "rule_id": "VOLATILITY_SHIFT",
                "text": (
                    f"Annualised realised volatility {change} "
                    f"({pre_vol * 100:.2f}% pre vs {post_vol * 100:.2f}% post)."
                ),
            }
        )

    if truncated_window:
        insights.append(
            {
                "rule_id": "TRUNCATED_WINDOW_NOTICE",
                "text": "Fewer than the requested trading sessions were available on at least one side of Day 0; metrics reflect available sessions only.",
            }
        )

    if overlapping_count > 0:
        insights.append(
            {
                "rule_id": "OVERLAPPING_EVENTS_CONTEXT",
                "text": (
                    f"{overlapping_count} other published event(s) occurred inside this window and may coincide with observed moves."
                ),
            }
        )

    return insights


def compute_event_impact(
    *,
    stock_symbol: str,
    benchmark_symbol: str,
    anchor_trading_date: str,
    window: int,
    stock_rows: List[Dict[str, Any]],
    benchmark_rows: List[Dict[str, Any]],
    overlapping_events_count: int = 0,
) -> Dict[str, Any]:
    """
    Pure quantitative event-study computation using Pandas and NumPy.
    Raises ValueError if anchor_trading_date cannot be mapped onto any stock trading session.
    """
    stock_df, stock_invalid, price_field_used = _compute_return_series(stock_rows)
    bench_df, bench_invalid, _ = _compute_return_series(benchmark_rows)

    if stock_df.empty:
        raise ValueError(f"No valid price observations available for {stock_symbol}.")

    stock_dates = stock_df["d"].tolist()
    day0_idx: Optional[int] = None
    for i, d in enumerate(stock_dates):
        if d >= anchor_trading_date:
            day0_idx = i
            break
    if day0_idx is None:
        raise ValueError(
            f"No trading sessions for {stock_symbol} exist on or after anchor date {anchor_trading_date}."
        )

    effective_anchor = stock_dates[day0_idx]
    start_idx = max(0, day0_idx - window)
    end_idx = min(len(stock_df) - 1, day0_idx + window)

    pre_sessions_count = day0_idx - start_idx
    post_sessions_count = end_idx - day0_idx
    truncated_window = (pre_sessions_count < window) or (post_sessions_count < window)

    win_df = stock_df.iloc[start_idx : end_idx + 1].copy().reset_index(drop=True)
    win_df["day_offset"] = [i - (day0_idx - start_idx) for i in range(len(win_df))]

    # Align benchmark returns on exact intersection of trading dates
    bench_map = bench_df.set_index("d")[["price", "ret"]].to_dict(orient="index") if not bench_df.empty else {}

    base_stock_price = float(win_df.iloc[0]["price"])
    first_bench_price: Optional[float] = None
    for d in win_df["d"]:
        if d in bench_map:
            first_bench_price = float(bench_map[d]["price"])
            break

    dates: List[str] = []
    day_offsets: List[int] = []
    prices: List[Optional[float]] = []
    indexed_stock: List[Optional[float]] = []
    indexed_benchmark: List[Optional[float]] = []
    stock_returns: List[Optional[float]] = []
    benchmark_returns: List[Optional[float]] = []
    abnormal_returns: List[Optional[float]] = []
    cumulative_ar: List[Optional[float]] = []
    volumes: List[Optional[int]] = []

    running_car = 0.0
    excluded_paired_observations = 0
    valid_ar_values: List[float] = []
    bench_prices_in_window: List[float] = []

    for _, row in win_df.iterrows():
        d = str(row["d"])
        offset = int(row["day_offset"])
        s_price = float(row["price"])
        s_ret = _clean_float(row["ret"], 6)
        vol = int(row["volume"]) if pd.notna(row["volume"]) else None

        b_entry = bench_map.get(d)
        b_price = _clean_float(b_entry["price"], 4) if b_entry else None
        b_ret = _clean_float(b_entry["ret"], 6) if b_entry else None
        if b_price is not None:
            bench_prices_in_window.append(b_price)

        idx_s = _clean_float((s_price / base_stock_price) * 100.0, 4) if base_stock_price > 0 else None
        idx_b = (
            _clean_float((b_price / first_bench_price) * 100.0, 4)
            if (b_price is not None and first_bench_price and first_bench_price > 0)
            else None
        )

        if s_ret is not None and b_ret is not None:
            ar_val = _clean_float(s_ret - b_ret, 6)
            if ar_val is not None:
                valid_ar_values.append(ar_val)
                running_car += ar_val
            car_point: Optional[float] = _clean_float(running_car, 6)
        else:
            ar_val = None
            car_point = _clean_float(running_car, 6) if valid_ar_values else None
            if s_ret is not None and b_ret is None:
                excluded_paired_observations += 1

        dates.append(d)
        day_offsets.append(offset)
        prices.append(_clean_float(s_price, 4))
        indexed_stock.append(idx_s)
        indexed_benchmark.append(idx_b)
        stock_returns.append(s_ret)
        benchmark_returns.append(b_ret)
        abnormal_returns.append(ar_val)
        cumulative_ar.append(car_point)
        volumes.append(vol)

    # Cumulative returns
    stock_cum_ret = _clean_float(
        (float(win_df.iloc[-1]["price"]) / base_stock_price) - 1.0, 6
    ) if len(win_df) >= 2 and base_stock_price > 0 else None

    bench_cum_ret = (
        _clean_float((bench_prices_in_window[-1] / bench_prices_in_window[0]) - 1.0, 6)
        if len(bench_prices_in_window) >= 2 and bench_prices_in_window[0] > 0
        else None
    )

    return_diff_pp = (
        _clean_float((stock_cum_ret - bench_cum_ret) * 100.0, 4)
        if stock_cum_ret is not None and bench_cum_ret is not None
        else None
    )

    market_adjusted_car = (
        _clean_float(sum(valid_ar_values), 6) if len(valid_ar_values) > 0 else None
    )

    # Relative volume: Day 0 volume / mean volume of 20 sessions strictly before Day 0
    rel_vol: Optional[float] = None
    rel_vol_reason: Optional[str] = None
    if day0_idx < 20:
        rel_vol_reason = "Insufficient prior data"
    else:
        prior_20 = stock_df.iloc[day0_idx - 20 : day0_idx]["volume"].dropna()
        day0_vol = stock_df.iloc[day0_idx]["volume"]
        if len(prior_20) < 20 or pd.isna(day0_vol):
            rel_vol_reason = "Insufficient prior data"
        else:
            mean_20 = float(prior_20.mean())
            if mean_20 <= 0:
                rel_vol_reason = "Zero trailing average volume"
            else:
                rel_vol = _clean_float(float(day0_vol) / mean_20, 4)

    # Realised volatility (ddof=1) for pre-event (offset < 0) and post-event (offset >= 0)
    pre_rets = [
        r for r, off in zip(stock_returns, day_offsets) if off < 0 and r is not None
    ]
    post_rets = [
        r for r, off in zip(stock_returns, day_offsets) if off >= 0 and r is not None
    ]

    if len(pre_rets) >= 3:
        pre_vol_daily = _clean_float(float(np.std(pre_rets, ddof=1)), 6)
        pre_vol_ann = (
            _clean_float(pre_vol_daily * math.sqrt(252.0), 6)
            if pre_vol_daily is not None
            else None
        )
        pre_vol_reason = None
    else:
        pre_vol_daily = None
        pre_vol_ann = None
        pre_vol_reason = "Fewer than 3 valid pre-event return observations"

    if len(post_rets) >= 3:
        post_vol_daily = _clean_float(float(np.std(post_rets, ddof=1)), 6)
        post_vol_ann = (
            _clean_float(post_vol_daily * math.sqrt(252.0), 6)
            if post_vol_daily is not None
            else None
        )
        post_vol_reason = None
    else:
        post_vol_daily = None
        post_vol_ann = None
        post_vol_reason = "Fewer than 3 valid post-event return observations"

    day0_pos = day_offsets.index(0)
    day0_return = stock_returns[day0_pos]
    day0_ar = abnormal_returns[day0_pos]

    metrics = {
        "stock_cumulative_return": stock_cum_ret,
        "benchmark_cumulative_return": bench_cum_ret,
        "return_difference_pp": return_diff_pp,
        "market_adjusted_car": market_adjusted_car,
        "relative_volume": rel_vol,
        "relative_volume_reason": rel_vol_reason,
        "pre_volatility_daily": pre_vol_daily,
        "pre_volatility_annualised": pre_vol_ann,
        "pre_volatility_reason": pre_vol_reason,
        "post_volatility_daily": post_vol_daily,
        "post_volatility_annualised": post_vol_ann,
        "post_volatility_reason": post_vol_reason,
        "day0_return": day0_return,
        "day0_abnormal_return": day0_ar,
    }

    insights = _generate_insights(
        stock_symbol=stock_symbol,
        benchmark_symbol=benchmark_symbol,
        window=window,
        metrics=metrics,
        truncated_window=truncated_window,
        overlapping_count=overlapping_events_count,
    )

    return {
        "effective_anchor_date": effective_anchor,
        "truncated_window": truncated_window,
        "pre_sessions_count": pre_sessions_count,
        "post_sessions_count": post_sessions_count,
        "price_field_used": price_field_used,
        "missing_data_count": stock_invalid + bench_invalid,
        "excluded_paired_observations": excluded_paired_observations,
        "series": {
            "dates": dates,
            "day_offsets": day_offsets,
            "prices": prices,
            "indexed_stock": indexed_stock,
            "indexed_benchmark": indexed_benchmark,
            "stock_returns": stock_returns,
            "benchmark_returns": benchmark_returns,
            "abnormal_returns": abnormal_returns,
            "cumulative_ar": cumulative_ar,
            "volumes": volumes,
        },
        "metrics": metrics,
        "insights": insights,
    }
