import type { EChartsOption } from "echarts";

const AXIS_COLOR = "#2d3652";
const GRID_COLOR = "#191e2e";
const TEXT_COLOR = "#94a3b8";
const ACCENT_VIOLET = "#8b5cf6";
const ACCENT_CYAN = "#38bdf8";
const POSITIVE_GREEN = "#10b981";
const NEGATIVE_RED = "#ef4444";
const WARNING_AMBER = "#f59e0b";

function baseGrid() {
  return { left: 16, right: 64, top: 38, bottom: 28, containLabel: true };
}

function darkTooltip(crosshair = false) {
  return {
    trigger: "axis" as const,
    backgroundColor: "#0e1018",
    borderColor: "#2d3652",
    borderWidth: 1,
    textStyle: { color: "#f1f5f9", fontSize: 11 },
    axisPointer: crosshair
      ? {
          type: "cross" as const,
          lineStyle: { color: "#475569", type: "dashed" as const },
          crossStyle: { color: "#475569", type: "dashed" as const },
          label: { backgroundColor: "#1e2436", color: "#f1f5f9", fontSize: 10 },
        }
      : {
          type: "line" as const,
          lineStyle: { color: "#475569", type: "dashed" as const },
        },
  };
}

function day0MarkLine(anchorDate: string) {
  return {
    symbol: "none",
    silent: true,
    lineStyle: { color: WARNING_AMBER, type: "dashed" as const, width: 1.5 },
    label: {
      formatter: "Day 0",
      color: WARNING_AMBER,
      backgroundColor: "#1e1608",
      borderColor: WARNING_AMBER,
      borderWidth: 1,
      borderRadius: 3,
      padding: [2, 5],
      fontSize: 10,
      position: "insideEndTop" as const,
    },
    data: [{ xAxis: anchorDate }],
  };
}

function formatCompactNumber(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1e7) return `${(val / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${(val / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
  return String(val);
}

function computeSma(values: number[], period: number): (number | null)[] {
  return values.map((_, idx) => {
    if (idx + 1 < period) return null;
    let sum = 0;
    for (let i = idx - period + 1; i <= idx; i++) {
      sum += values[i];
    }
    return Number((sum / period).toFixed(2));
  });
}

export function buildPriceChartOption(
  dates: string[],
  prices: (number | null)[],
  anchorDate: string,
  symbol: string
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(true),
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      boundaryGap: false,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    series: [
      {
        name: symbol,
        type: "line",
        data: prices,
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { color: ACCENT_VIOLET, width: 2.2 },
        itemStyle: { color: ACCENT_VIOLET },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(139, 92, 246, 0.25)" },
              { offset: 1, color: "rgba(139, 92, 246, 0.0)" },
            ],
          },
        },
        markLine: day0MarkLine(anchorDate),
      },
    ],
  };
}

export function buildIndexedComparisonOption(
  dates: string[],
  indexedStock: (number | null)[],
  indexedBenchmark: (number | null)[],
  anchorDate: string,
  stockSymbol: string,
  benchmarkSymbol: string
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(true),
    legend: { top: 4, left: 12, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      boundaryGap: false,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    series: [
      {
        name: `${stockSymbol} (Base 100)`,
        type: "line",
        data: indexedStock,
        showSymbol: false,
        lineStyle: { color: ACCENT_VIOLET, width: 2.2 },
        itemStyle: { color: ACCENT_VIOLET },
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: `${benchmarkSymbol} (Base 100)`,
        type: "line",
        data: indexedBenchmark,
        showSymbol: false,
        lineStyle: { color: ACCENT_CYAN, width: 2 },
        itemStyle: { color: ACCENT_CYAN },
      },
    ],
  };
}

export function buildDailyReturnsOption(
  dates: string[],
  stockReturns: (number | null)[],
  benchmarkReturns: (number | null)[],
  anchorDate: string,
  stockSymbol: string,
  benchmarkSymbol: string
): EChartsOption {
  const toPct = (arr: (number | null)[]) =>
    arr.map((v) => (v === null ? null : Number((v * 100).toFixed(3))));
  const stockPct = toPct(stockReturns);
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(false),
    legend: { top: 4, left: 12, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10, formatter: "{value}%" },
    },
    series: [
      {
        name: `${stockSymbol} Return %`,
        type: "bar",
        data: stockPct.map((v) =>
          v === null
            ? null
            : { value: v, itemStyle: { color: v >= 0 ? POSITIVE_GREEN : NEGATIVE_RED, borderRadius: [2, 2, 0, 0] } }
        ),
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: `${benchmarkSymbol} Return %`,
        type: "line",
        data: toPct(benchmarkReturns),
        showSymbol: false,
        lineStyle: { color: ACCENT_CYAN, width: 1.8 },
        itemStyle: { color: ACCENT_CYAN },
      },
    ],
  };
}

export function buildAbnormalReturnOption(
  dates: string[],
  abnormalReturns: (number | null)[],
  cumulativeAr: (number | null)[],
  anchorDate: string
): EChartsOption {
  const arPct = abnormalReturns.map((v) =>
    v === null ? null : Number((v * 100).toFixed(3))
  );
  const carPct = cumulativeAr.map((v) =>
    v === null ? null : Number((v * 100).toFixed(3))
  );
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(true),
    legend: { top: 4, left: 12, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10, formatter: "{value}%" },
    },
    series: [
      {
        name: "Abnormal Return (AR %)",
        type: "bar",
        data: arPct.map((v) =>
          v === null
            ? null
            : {
                value: v,
                itemStyle: {
                  color: v >= 0 ? "rgba(16, 185, 129, 0.78)" : "rgba(239, 68, 68, 0.78)",
                  borderRadius: [2, 2, 0, 0],
                },
              }
        ),
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: "Market-Adjusted CAR (%)",
        type: "line",
        data: carPct,
        showSymbol: false,
        lineStyle: { color: WARNING_AMBER, width: 2.2 },
        itemStyle: { color: WARNING_AMBER },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(245, 158, 11, 0.16)" },
              { offset: 1, color: "rgba(245, 158, 11, 0.0)" },
            ],
          },
        },
      },
    ],
  };
}

export function buildVolumeOption(
  dates: string[],
  volumes: (number | null)[],
  anchorDate: string
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(false),
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: {
        color: TEXT_COLOR,
        fontSize: 10,
        formatter: (value: number) => formatCompactNumber(value),
      },
    },
    series: [
      {
        name: "Volume",
        type: "bar",
        data: volumes.map((v, idx) =>
          v === null
            ? null
            : {
                value: v,
                itemStyle: {
                  color: dates[idx] === anchorDate ? WARNING_AMBER : "rgba(139, 92, 246, 0.55)",
                  borderRadius: [2, 2, 0, 0],
                },
              }
        ),
        markLine: day0MarkLine(anchorDate),
      },
    ],
  };
}

export interface ReplayCandle {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export function buildReplayCandlestickOption(
  candles: ReplayCandle[],
  symbol: string,
  startDate?: string
): EChartsOption {
  const dates = candles.map((c) => c.d);
  const closes = candles.map((c) => c.c);
  // ECharts candlestick data order: [open, close, lowest, highest]
  const ohlc = candles.map((c) => [c.o, c.c, c.l, c.h]);
  const volumes = candles.map((c) => ({
    value: c.v,
    itemStyle: { color: c.c >= c.o ? "rgba(16, 185, 129, 0.45)" : "rgba(239, 68, 68, 0.45)" },
  }));

  const series: NonNullable<EChartsOption["series"]> = [
    {
      name: symbol,
      type: "candlestick",
      data: ohlc,
      itemStyle: {
        color: POSITIVE_GREEN,
        color0: NEGATIVE_RED,
        borderColor: POSITIVE_GREEN,
        borderColor0: NEGATIVE_RED,
      },
      markLine: startDate && dates.includes(startDate) ? day0MarkLine(startDate) : undefined,
    },
    {
      name: "Volume",
      type: "bar",
      xAxisIndex: 1,
      yAxisIndex: 1,
      data: volumes,
    },
  ];

  if (candles.length >= 20) {
    series.push({
      name: "SMA 20",
      type: "line",
      data: computeSma(closes, 20),
      showSymbol: false,
      smooth: true,
      lineStyle: { color: ACCENT_CYAN, width: 1.5 },
      itemStyle: { color: ACCENT_CYAN },
    });
  }

  if (candles.length >= 50) {
    series.push({
      name: "SMA 50",
      type: "line",
      data: computeSma(closes, 50),
      showSymbol: false,
      smooth: true,
      lineStyle: { color: WARNING_AMBER, width: 1.5 },
      itemStyle: { color: WARNING_AMBER },
    });
  }

  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(true),
    legend: {
      top: 2,
      left: 12,
      textStyle: { color: TEXT_COLOR, fontSize: 11 },
    },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    grid: [
      { left: 16, right: 64, top: 34, height: "58%", containLabel: true },
      { left: 16, right: 64, top: "74%", height: "16%", containLabel: true },
    ],
    xAxis: [
      {
        type: "category",
        data: dates,
        axisLine: { lineStyle: { color: AXIS_COLOR } },
        axisLabel: { show: false },
      },
      {
        type: "category",
        gridIndex: 1,
        data: dates,
        axisLine: { lineStyle: { color: AXIS_COLOR } },
        axisLabel: { color: TEXT_COLOR, fontSize: 10 },
      },
    ],
    yAxis: [
      {
        scale: true,
        position: "right",
        splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
        axisLabel: { color: TEXT_COLOR, fontSize: 10 },
      },
      {
        scale: true,
        position: "right",
        gridIndex: 1,
        splitNumber: 2,
        axisLabel: {
          color: TEXT_COLOR,
          fontSize: 9,
          formatter: (value: number) => formatCompactNumber(value),
        },
        splitLine: { show: false },
      },
    ],
    series,
  };
}

export function buildEquityCurveOption(
  points: Array<{ date: string; equity: number }>
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: darkTooltip(true),
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: points.map((p) => p.date),
      boundaryGap: false,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      position: "right",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR, type: "dashed" } },
      axisLabel: {
        color: TEXT_COLOR,
        fontSize: 10,
        formatter: (value: number) => `₹${formatCompactNumber(value)}`,
      },
    },
    series: [
      {
        name: "Total Equity (INR)",
        type: "line",
        data: points.map((p) => p.equity),
        showSymbol: false,
        smooth: 0.15,
        lineStyle: { color: POSITIVE_GREEN, width: 2.2 },
        itemStyle: { color: POSITIVE_GREEN },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(16, 185, 129, 0.24)" },
              { offset: 1, color: "rgba(16, 185, 129, 0.0)" },
            ],
          },
        },
      },
    ],
  };
}
