import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Download, ExternalLink, FileText, Info } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  ChartContainer,
  EmptyState,
  ErrorState,
  MetricCard,
  Select,
  Skeleton,
} from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";
import { downloadCsv, exportPdfReport } from "@/lib/export";
import {
  buildAbnormalReturnOption,
  buildDailyReturnsOption,
  buildIndexedComparisonOption,
  buildPriceChartOption,
  buildVolumeOption,
} from "@/lib/charts";
import { formatPercent, formatRatio } from "@/lib/format";
import type { EventRecord } from "./EventsPage";

interface InstrumentItem {
  symbol: string;
  name: string;
  instrument_type: "equity" | "index" | "sector_index";
  first_date: string | null;
  last_date: string | null;
  row_count: number;
}

interface ImpactResponse {
  event: {
    id: string;
    title: string;
    category: string;
    event_date: string;
    anchor_trading_date: string;
    effective_anchor_date: string;
    source_name: string;
    source_url: string;
  };
  stock: { symbol: string; name: string };
  benchmark: { symbol: string; name: string };
  window: 5 | 10 | 20;
  truncated_window: boolean;
  pre_sessions_count: number;
  post_sessions_count: number;
  series: {
    dates: string[];
    day_offsets: number[];
    prices: (number | null)[];
    indexed_stock: (number | null)[];
    indexed_benchmark: (number | null)[];
    stock_returns: (number | null)[];
    benchmark_returns: (number | null)[];
    abnormal_returns: (number | null)[];
    cumulative_ar: (number | null)[];
    volumes: (number | null)[];
  };
  metrics: {
    stock_cumulative_return: number | null;
    benchmark_cumulative_return: number | null;
    return_difference_pp: number | null;
    market_adjusted_car: number | null;
    relative_volume: number | null;
    relative_volume_reason: string | null;
    pre_volatility_daily: number | null;
    pre_volatility_annualised: number | null;
    pre_volatility_reason: string | null;
    post_volatility_daily: number | null;
    post_volatility_annualised: number | null;
    post_volatility_reason: string | null;
    day0_return: number | null;
    day0_abnormal_return: number | null;
  };
  missing_data_count: number;
  excluded_paired_observations: number;
  overlapping_events: Array<{
    id: string;
    title: string;
    event_date: string;
    anchor_trading_date: string;
  }>;
  source_name: string;
  source_url: string;
  data_as_of: string | null;
  adjustment_basis: string;
  price_field_used: string;
  methodology_note: string;
  disclaimer: string;
  insights: Array<{ rule_id: string; text: string }>;
}

export function ImpactExplorerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [instruments, setInstruments] = useState<InstrumentItem[]>([]);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [eventId, setEventId] = useState(searchParams.get("event_id") || "");
  const [symbol, setSymbol] = useState(searchParams.get("symbol") || "");
  const [benchmark, setBenchmark] = useState(searchParams.get("benchmark") || "NIFTY 50");
  const [windowSize, setWindowSize] = useState<5 | 10 | 20>(() => {
    const w = Number(searchParams.get("window"));
    return w === 5 || w === 10 || w === 20 ? w : 20;
  });

  const [impact, setImpact] = useState<ImpactResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadSelectors = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const [evtRes, instRes] = await Promise.all([
        apiClient.request<{ items: EventRecord[] }>("/api/events?limit=50"),
        apiClient.request<InstrumentItem[]>("/api/instruments"),
      ]);
      setEvents(evtRes.items);
      setInstruments(instRes);

      if (!eventId && evtRes.items.length > 0) {
        setEventId(evtRes.items[0].id);
      }
      const equities = instRes.filter((i) => i.instrument_type === "equity" && i.row_count > 0);
      const allStocks = equities.length > 0 ? equities : instRes.filter((i) => i.instrument_type === "equity");
      if (!symbol && allStocks.length > 0) {
        setSymbol(allStocks[0].symbol);
      }
      const indicesWithData = instRes.filter(
        (i) => i.instrument_type !== "equity" && i.row_count > 0
      );
      if (indicesWithData.length > 0 && !indicesWithData.some((b) => b.symbol === benchmark)) {
        setBenchmark(indicesWithData[0].symbol);
      }
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : "Failed to load selector metadata.");
    } finally {
      setMetaLoading(false);
    }
  }, [benchmark, eventId, symbol]);

  useEffect(() => {
    void loadSelectors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchImpact = useCallback(async () => {
    if (!eventId || !symbol || !benchmark) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        event_id: eventId,
        symbol,
        benchmark,
        window: String(windowSize),
      });
      const res = await apiClient.request<ImpactResponse>(`/api/impact?${qs.toString()}`, {
        signal: controller.signal,
      });
      setImpact(res);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setImpact(null);
      setError(err instanceof ApiError ? err.message : "Failed to compute event impact.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [benchmark, eventId, symbol, windowSize]);

  useEffect(() => {
    if (metaLoading || !eventId || !symbol || !benchmark) return;
    setSearchParams({ event_id: eventId, symbol, benchmark, window: String(windowSize) }, { replace: true });
    const timer = setTimeout(() => {
      void fetchImpact();
    }, 250);
    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [benchmark, eventId, fetchImpact, metaLoading, setSearchParams, symbol, windowSize]);

  const equityOptions = useMemo(
    () =>
      instruments
        .filter((i) => i.instrument_type === "equity")
        .map((i) => ({
          value: i.symbol,
          label: `${i.symbol} (${i.row_count > 0 ? `${i.first_date}..${i.last_date}` : "No data"})`,
        })),
    [instruments]
  );

  const benchmarkOptions = useMemo(() => {
    return instruments
      .filter((i) => i.instrument_type !== "equity")
      .map((i) => ({
        value: i.symbol,
        label:
          i.row_count > 0
            ? `${i.symbol} — ${i.name}`
            : `${i.symbol} (No imported data)`,
        disabled: i.row_count === 0,
      }));
  }, [instruments]);

  const priceOpt = useMemo(
    () =>
      impact
        ? buildPriceChartOption(
            impact.series.dates,
            impact.series.prices,
            impact.event.effective_anchor_date,
            impact.stock.symbol
          )
        : null,
    [impact]
  );

  const indexedOpt = useMemo(
    () =>
      impact
        ? buildIndexedComparisonOption(
            impact.series.dates,
            impact.series.indexed_stock,
            impact.series.indexed_benchmark,
            impact.event.effective_anchor_date,
            impact.stock.symbol,
            impact.benchmark.symbol
          )
        : null,
    [impact]
  );

  const returnsOpt = useMemo(
    () =>
      impact
        ? buildDailyReturnsOption(
            impact.series.dates,
            impact.series.stock_returns,
            impact.series.benchmark_returns,
            impact.event.effective_anchor_date,
            impact.stock.symbol,
            impact.benchmark.symbol
          )
        : null,
    [impact]
  );

  const arOpt = useMemo(
    () =>
      impact
        ? buildAbnormalReturnOption(
            impact.series.dates,
            impact.series.abnormal_returns,
            impact.series.cumulative_ar,
            impact.event.effective_anchor_date
          )
        : null,
    [impact]
  );

  const volOpt = useMemo(
    () =>
      impact
        ? buildVolumeOption(
            impact.series.dates,
            impact.series.volumes,
            impact.event.effective_anchor_date
          )
        : null,
    [impact]
  );

  if (metaLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (metaError) {
    return <ErrorState message={metaError} onRetry={() => void loadSelectors()} />;
  }

  if (events.length === 0) {
    return (
      <EmptyState
        title="No published events available"
        description="An administrator must publish at least one verified event before you can run an Event Impact Explorer analysis."
        action={
          <Link to="/events" className="text-xs font-medium text-accent hover:underline">
            Go to Event Library
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card
        title="Event Study Parameters"
        subtitle="Select a published event, stock, benchmark with coverage, and trading-session window [-N, +N]."
        actions={
          impact ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const rows = impact.series.dates.map((d, idx) => [
                    d,
                    impact.series.day_offsets[idx],
                    impact.series.prices[idx],
                    impact.series.indexed_stock[idx],
                    impact.series.indexed_benchmark[idx],
                    impact.series.stock_returns[idx],
                    impact.series.benchmark_returns[idx],
                    impact.series.abnormal_returns[idx],
                    impact.series.cumulative_ar[idx],
                    impact.series.volumes[idx],
                  ]);
                  downloadCsv(
                    `impact_${impact.stock.symbol}_vs_${impact.benchmark.symbol}_${impact.event.effective_anchor_date}.csv`,
                    [
                      "Date",
                      "Day Offset",
                      `${impact.stock.symbol} Close`,
                      `${impact.stock.symbol} Indexed`,
                      `${impact.benchmark.symbol} Indexed`,
                      `${impact.stock.symbol} Return (%)`,
                      `${impact.benchmark.symbol} Return (%)`,
                      "Abnormal Return (%)",
                      "Cumulative AR (%)",
                      "Volume",
                    ],
                    rows
                  );
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  exportPdfReport(
                    `Event Impact Report: ${impact.stock.symbol} vs ${impact.benchmark.symbol}`,
                    `${impact.event.title} (${impact.event.event_date})`,
                    [
                      {
                        heading: "Event & Study Parameters",
                        pairs: [
                          { label: "Event", value: impact.event.title },
                          { label: "Event Date", value: impact.event.event_date },
                          { label: "Day 0 (Anchor)", value: impact.event.effective_anchor_date },
                          { label: "Stock", value: `${impact.stock.symbol} — ${impact.stock.name}` },
                          { label: "Benchmark", value: `${impact.benchmark.symbol} — ${impact.benchmark.name}` },
                          { label: "Window", value: `[-${impact.pre_sessions_count}, +${impact.post_sessions_count}]` },
                        ],
                      },
                      {
                        heading: "Summary Metrics",
                        pairs: [
                          { label: `${impact.stock.symbol} Cum. Return`, value: formatPercent(impact.metrics.stock_cumulative_return) },
                          { label: `${impact.benchmark.symbol} Cum. Return`, value: formatPercent(impact.metrics.benchmark_cumulative_return) },
                          { label: "Market-Adjusted CAR", value: formatPercent(impact.metrics.market_adjusted_car) },
                          { label: "Day 0 Return", value: formatPercent(impact.metrics.day0_return) },
                          { label: "Day 0 Abnormal Return", value: formatPercent(impact.metrics.day0_abnormal_return) },
                          { label: "Relative Volume", value: formatRatio(impact.metrics.relative_volume) },
                        ],
                      },
                      {
                        heading: "Key Insights",
                        paragraphs: impact.insights.map((ins) => `• ${ins.text}`),
                      },
                      {
                        heading: "Daily Event-Window Series",
                        headers: ["Date", "Offset", "Close", "Stock Ret %", "Bench Ret %", "CAR %"],
                        rows: impact.series.dates.map((d, idx) => [
                          d,
                          impact.series.day_offsets[idx],
                          impact.series.prices[idx] ?? "—",
                          impact.series.stock_returns[idx] ?? "—",
                          impact.series.benchmark_returns[idx] ?? "—",
                          impact.series.cumulative_ar[idx] ?? "—",
                        ]),
                      },
                    ]
                  );
                }}
              >
                <FileText className="h-3.5 w-3.5" />
                Export PDF
              </Button>
            </div>
          ) : undefined
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Select
            label="Published Event"
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
            options={events.map((ev) => ({
              value: ev.id,
              label: `${ev.event_date} — ${ev.title}`,
            }))}
          />
          <Select
            label="Stock"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            options={equityOptions}
          />
          <Select
            label="Benchmark Index"
            value={benchmark}
            onChange={(e) => setBenchmark(e.target.value)}
            options={benchmarkOptions}
          />
          <Select
            label="Window (Trading Sessions)"
            value={String(windowSize)}
            onChange={(e) => setWindowSize(Number(e.target.value) as 5 | 10 | 20)}
            options={[
              { value: "5", label: "[-5, +5] sessions" },
              { value: "10", label: "[-10, +10] sessions" },
              { value: "20", label: "[-20, +20] sessions" },
            ]}
          />
        </div>
      </Card>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchImpact()} />
      ) : impact ? (
        <>
          <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-ink-primary">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-warning">{impact.disclaimer}</div>
              <div className="flex flex-wrap gap-2">
                <Badge tone="neutral">
                  Window: [-{impact.pre_sessions_count}, +{impact.post_sessions_count}]
                </Badge>
                <Badge tone="neutral">Price field: {impact.price_field_used}</Badge>
                <Badge tone="neutral">Basis: {impact.adjustment_basis}</Badge>
                {impact.truncated_window && <Badge tone="warning">Truncated Window</Badge>}
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-secondary">
              <span>Event: {impact.event.title}</span>
              <span>Event Date: {impact.event.event_date}</span>
              <span>Day 0 (Anchor): {impact.event.effective_anchor_date}</span>
              <span>Data As Of: {impact.data_as_of || "—"}</span>
              <span>Missing rows: {impact.missing_data_count}</span>
              <span>Excluded paired dates: {impact.excluded_paired_observations}</span>
              <a
                href={impact.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-accent hover:underline"
              >
                Source: {impact.source_name}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label={`${impact.stock.symbol} Cumulative`}
              value={formatPercent(impact.metrics.stock_cumulative_return)}
              tone={
                (impact.metrics.stock_cumulative_return ?? 0) >= 0 ? "positive" : "negative"
              }
              hint={`Day 0 return: ${formatPercent(impact.metrics.day0_return)}`}
            />
            <MetricCard
              label={`${impact.benchmark.symbol} Cumulative`}
              value={formatPercent(impact.metrics.benchmark_cumulative_return)}
              hint={
                impact.metrics.return_difference_pp !== null
                  ? `Diff: ${impact.metrics.return_difference_pp >= 0 ? "+" : ""}${impact.metrics.return_difference_pp.toFixed(2)} pp`
                  : undefined
              }
            />
            <MetricCard
              label="Market-Adjusted CAR"
              value={formatPercent(impact.metrics.market_adjusted_car)}
              tone={(impact.metrics.market_adjusted_car ?? 0) >= 0 ? "accent" : "negative"}
              hint={`Day 0 AR: ${formatPercent(impact.metrics.day0_abnormal_return)}`}
            />
            <MetricCard
              label="Day 0 Relative Volume"
              value={formatRatio(impact.metrics.relative_volume)}
              hint={impact.metrics.relative_volume_reason || "vs 20 prior sessions"}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card title="Realised Volatility (Pre vs Post Day 0)" subtitle="Sample std dev (ddof=1)">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="rounded border border-border bg-canvas p-3">
                  <div className="text-ink-muted">Pre-Event [-N, -1]</div>
                  <div className="mt-1 text-base font-semibold tabular-nums">
                    {formatPercent(impact.metrics.pre_volatility_annualised, 2, false)} (ann.)
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-secondary">
                    {impact.metrics.pre_volatility_reason ||
                      `Daily: ${formatPercent(impact.metrics.pre_volatility_daily, 2, false)}`}
                  </div>
                </div>
                <div className="rounded border border-border bg-canvas p-3">
                  <div className="text-ink-muted">Post-Event [0, +N]</div>
                  <div className="mt-1 text-base font-semibold tabular-nums">
                    {formatPercent(impact.metrics.post_volatility_annualised, 2, false)} (ann.)
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-secondary">
                    {impact.metrics.post_volatility_reason ||
                      `Daily: ${formatPercent(impact.metrics.post_volatility_daily, 2, false)}`}
                  </div>
                </div>
              </div>
            </Card>

            <Card title="Rule-Based Observations" subtitle="Descriptive only; historical association is not causation">
              <ul className="space-y-2 text-xs text-ink-secondary">
                {impact.insights.map((ins) => (
                  <li key={ins.rule_id} className="flex items-start gap-2">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{ins.text}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {impact.overlapping_events.length > 0 && (
            <Card title="Overlapping Published Events in Window">
              <div className="space-y-2 text-xs">
                {impact.overlapping_events.map((ov) => (
                  <div
                    key={ov.id}
                    className="flex items-center justify-between rounded border border-warning/30 bg-warning/5 px-3 py-2"
                  >
                    <span className="flex items-center gap-2 text-ink-primary">
                      <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                      {ov.title}
                    </span>
                    <span className="tabular-nums text-ink-muted">
                      Day 0: {ov.anchor_trading_date}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {priceOpt && indexedOpt && returnsOpt && arOpt && volOpt && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card title={`${impact.stock.symbol} Price Series`}>
                <ChartContainer
                  option={priceOpt}
                  ariaLabel={`${impact.stock.symbol} closing price chart`}
                  textSummary={`Price series from ${impact.series.dates[0]} to ${impact.series.dates[impact.series.dates.length - 1]} with Day 0 at ${impact.event.effective_anchor_date}.`}
                />
              </Card>
              <Card title={`Indexed Performance (${impact.stock.symbol} vs ${impact.benchmark.symbol}, Base = 100)`}>
                <ChartContainer
                  option={indexedOpt}
                  ariaLabel="Indexed comparison chart"
                  textSummary={`${impact.stock.symbol} cumulative return ${formatPercent(impact.metrics.stock_cumulative_return)} vs ${impact.benchmark.symbol} ${formatPercent(impact.metrics.benchmark_cumulative_return)}.`}
                />
              </Card>
              <Card title="Daily Returns Comparison">
                <ChartContainer
                  option={returnsOpt}
                  ariaLabel="Daily returns chart"
                  textSummary={`Day 0 daily return for ${impact.stock.symbol} was ${formatPercent(impact.metrics.day0_return)}.`}
                />
              </Card>
              <Card title="Abnormal Returns & Market-Adjusted CAR">
                <ChartContainer
                  option={arOpt}
                  ariaLabel="Abnormal returns and cumulative abnormal return chart"
                  textSummary={`Market-adjusted CAR across the window was ${formatPercent(impact.metrics.market_adjusted_car)}.`}
                />
              </Card>
              <Card title="Trading Volume" className="lg:col-span-2">
                <ChartContainer
                  option={volOpt}
                  height={240}
                  ariaLabel="Volume bars chart"
                  textSummary={`Day 0 relative volume: ${formatRatio(impact.metrics.relative_volume)}.`}
                />
              </Card>
            </div>
          )}

          <p className="text-[11px] text-ink-muted">{impact.methodology_note}</p>
        </>
      ) : null}
    </div>
  );
}
