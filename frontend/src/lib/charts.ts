import type { EChartsOption } from "echarts";

const AXIS_COLOR = "#64748b";
const GRID_COLOR = "#1e293b";
const TEXT_COLOR = "#94a3b8";

function baseGrid() {
  return { left: 52, right: 24, top: 36, bottom: 32, containLabel: true };
}

function day0MarkLine(anchorDate: string) {
  return {
    symbol: "none",
    silent: true,
    lineStyle: { color: "#f59e0b", type: "dashed" as const, width: 1.5 },
    label: {
      formatter: "Day 0",
      color: "#f59e0b",
      fontSize: 11,
      position: "insideEndTop" as const,
    },
    data: [{ xAxis: anchorDate }],
  };
}

export function buildPriceChartOption(
  dates: string[],
  prices: (number | null)[],
  anchorDate: string,
  symbol: string
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: { trigger: "axis" },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    series: [
      {
        name: symbol,
        type: "line",
        data: prices,
        showSymbol: false,
        lineStyle: { color: "#14b8a6", width: 2 },
        itemStyle: { color: "#14b8a6" },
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
    tooltip: { trigger: "axis" },
    legend: { top: 4, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    series: [
      {
        name: `${stockSymbol} (Base 100)`,
        type: "line",
        data: indexedStock,
        showSymbol: false,
        lineStyle: { color: "#14b8a6", width: 2 },
        itemStyle: { color: "#14b8a6" },
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: `${benchmarkSymbol} (Base 100)`,
        type: "line",
        data: indexedBenchmark,
        showSymbol: false,
        lineStyle: { color: "#38bdf8", width: 2 },
        itemStyle: { color: "#38bdf8" },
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
  return {
    backgroundColor: "transparent",
    tooltip: { trigger: "axis" },
    legend: { top: 4, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10, formatter: "{value}%" },
    },
    series: [
      {
        name: `${stockSymbol} Return %`,
        type: "bar",
        data: toPct(stockReturns),
        itemStyle: { color: "#14b8a6" },
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: `${benchmarkSymbol} Return %`,
        type: "line",
        data: toPct(benchmarkReturns),
        showSymbol: false,
        lineStyle: { color: "#38bdf8", width: 1.5 },
        itemStyle: { color: "#38bdf8" },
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
    tooltip: { trigger: "axis" },
    legend: { top: 4, textStyle: { color: TEXT_COLOR, fontSize: 11 } },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10, formatter: "{value}%" },
    },
    series: [
      {
        name: "Abnormal Return (AR %)",
        type: "bar",
        data: arPct.map((v) =>
          v === null
            ? null
            : { value: v, itemStyle: { color: v >= 0 ? "#10b981" : "#f43f5e" } }
        ),
        markLine: day0MarkLine(anchorDate),
      },
      {
        name: "Market-Adjusted CAR (%)",
        type: "line",
        data: carPct,
        showSymbol: false,
        lineStyle: { color: "#f59e0b", width: 2 },
        itemStyle: { color: "#f59e0b" },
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
    tooltip: { trigger: "axis" },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: dates,
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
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
                  color: dates[idx] === anchorDate ? "#f59e0b" : "#334155",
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
  // ECharts candlestick data order: [open, close, lowest, highest]
  const ohlc = candles.map((c) => [c.o, c.c, c.l, c.h]);
  const volumes = candles.map((c) => ({
    value: c.v,
    itemStyle: { color: c.c >= c.o ? "#10b98166" : "#f43f5e66" },
  }));

  return {
    backgroundColor: "transparent",
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    grid: [
      { left: 54, right: 20, top: 24, height: "58%", containLabel: true },
      { left: 54, right: 20, top: "73%", height: "18%", containLabel: true },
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
        splitLine: { lineStyle: { color: GRID_COLOR } },
        axisLabel: { color: TEXT_COLOR, fontSize: 10 },
      },
      {
        scale: true,
        gridIndex: 1,
        splitNumber: 2,
        axisLabel: { show: false },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: symbol,
        type: "candlestick",
        data: ohlc,
        itemStyle: {
          color: "#10b981",
          color0: "#f43f5e",
          borderColor: "#10b981",
          borderColor0: "#f43f5e",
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
    ],
  };
}

export function buildEquityCurveOption(
  points: Array<{ date: string; equity: number }>
): EChartsOption {
  return {
    backgroundColor: "transparent",
    tooltip: { trigger: "axis" },
    grid: baseGrid(),
    xAxis: {
      type: "category",
      data: points.map((p) => p.date),
      axisLine: { lineStyle: { color: AXIS_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    yAxis: {
      type: "value",
      scale: true,
      splitLine: { lineStyle: { color: GRID_COLOR } },
      axisLabel: { color: TEXT_COLOR, fontSize: 10 },
    },
    series: [
      {
        name: "Total Equity (INR)",
        type: "line",
        data: points.map((p) => p.equity),
        showSymbol: false,
        lineStyle: { color: "#14b8a6", width: 2 },
        itemStyle: { color: "#14b8a6" },
      },
    ],
  };
}
