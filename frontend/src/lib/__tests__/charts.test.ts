import { describe, expect, it } from "vitest";
import {
  buildAbnormalReturnOption,
  buildDailyReturnsOption,
  buildEquityCurveOption,
  buildIndexedComparisonOption,
  buildPriceChartOption,
  buildReplayCandlestickOption,
  buildVolumeOption,
} from "../charts";

describe("ECharts option builders", () => {
  const dates = ["2025-02-05", "2025-02-06", "2025-02-07"];
  const anchor = "2025-02-06";

  it("builds price and indexed comparison options with Day 0 markLine", () => {
    const priceOpt = buildPriceChartOption(dates, [100, 104, 103], anchor, "RELIANCE");
    expect((priceOpt.series as Array<{ markLine?: { data?: unknown[] } }>)[0].markLine?.data).toEqual([
      { xAxis: anchor },
    ]);

    const idxOpt = buildIndexedComparisonOption(
      dates,
      [100, 104, 103],
      [100, 101, 102],
      anchor,
      "RELIANCE",
      "NIFTY 50"
    );
    expect((idxOpt.series as unknown[]).length).toBe(2);
  });

  it("builds returns, CAR, and volume options cleanly", () => {
    const retOpt = buildDailyReturnsOption(
      dates,
      [null, 0.04, -0.0096],
      [null, 0.01, 0.0099],
      anchor,
      "RELIANCE",
      "NIFTY 50"
    );
    expect((retOpt.series as unknown[]).length).toBe(2);

    const arOpt = buildAbnormalReturnOption(
      dates,
      [null, 0.03, -0.0195],
      [null, 0.03, 0.0105],
      anchor
    );
    expect((arOpt.series as unknown[]).length).toBe(2);

    const volOpt = buildVolumeOption(dates, [1000, 2500, 1200], anchor);
    expect((volOpt.series as unknown[]).length).toBe(1);

    const candleOpt = buildReplayCandlestickOption(
      [{ d: "2025-02-05", o: 100, h: 105, l: 98, c: 102, v: 1000 }],
      "RELIANCE"
    );
    expect((candleOpt.series as unknown[]).length).toBe(2);

    const eqOpt = buildEquityCurveOption([{ date: "2025-02-05", equity: 100000 }]);
    expect((eqOpt.series as unknown[]).length).toBe(1);
  });
});
