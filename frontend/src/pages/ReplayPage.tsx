import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Flag,
  Pause,
  Play,
  Plus,
  ShoppingCart,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  ChartContainer,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  MetricCard,
  Modal,
  Select,
  Skeleton,
  useToast,
  type Column,
} from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";
import { downloadCsv, exportPdfReport } from "@/lib/export";
import {
  buildEquityCurveOption,
  buildReplayCandlestickOption,
  type ReplayCandle,
} from "@/lib/charts";
import { formatIndianNumber, formatINR, formatPercent } from "@/lib/format";
import type { EventRecord } from "./EventsPage";

interface InstrumentItem {
  symbol: string;
  name: string;
  instrument_type: string;
  first_date: string | null;
  last_date: string | null;
  row_count: number;
}

interface ReplayOrder {
  id: string;
  side: "BUY" | "SELL";
  quantity: number;
  submitted_visible_date: string;
  executed_date: string | null;
  execution_price: number | null;
  status: "pending" | "executed" | "rejected" | "cancelled";
  rejection_reason: string | null;
  realised_pnl: number | null;
}

interface ReplayPortfolio {
  starting_capital: number;
  cash: number;
  held_qty: number;
  avg_entry_price: number;
  latest_visible_close: number;
  holdings_value: number;
  unrealised_pnl: number;
  realised_pnl: number;
  total_equity: number;
  gross_pnl: number;
  gross_return_pct: number;
  max_drawdown_pct: number;
  completed_trades: number;
  benchmark_symbol: string;
  benchmark_return_pct: number | null;
  difference_pp: number | null;
  pnl_disclosure: string;
}

interface ReplaySessionState {
  session: {
    id: string;
    symbol: string;
    benchmark_symbol: string;
    event_id: string | null;
    start_date: string;
    current_visible_date: string;
    end_date: string | null;
    status: "active" | "completed" | "abandoned";
    version: number;
    pending_order_id: string | null;
    has_next_session: boolean;
  };
  portfolio: ReplayPortfolio;
  visible_candles: ReplayCandle[];
  orders: ReplayOrder[];
  equity_curve: Array<{ date: string; equity: number }>;
  execution_rule: string;
  disclaimer: string;
  snapped_start_date_notice?: string | null;
}

interface ReplayListItem {
  id: string;
  symbol: string;
  start_date: string;
  current_visible_date: string;
  status: "active" | "completed" | "abandoned";
  completed_trades: number;
  updated_at: string;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReplayPage() {
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramSessionId = searchParams.get("session_id") || "";

  const [instruments, setInstruments] = useState<InstrumentItem[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [savedSessions, setSavedSessions] = useState<ReplayListItem[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  // Create session form
  const [symbol, setSymbol] = useState(searchParams.get("symbol") || "RELIANCE");
  const [eventId, setEventId] = useState(searchParams.get("event_id") || "");
  const [startDate, setStartDate] = useState(searchParams.get("start_date") || "");
  const [capital, setCapital] = useState("100000");
  const [rangeInfo, setRangeInfo] = useState<{
    earliest_start_date: string | null;
    latest_end_date: string | null;
  } | null>(null);
  const [creating, setCreating] = useState(false);

  // Active session state
  const [activeState, setActiveState] = useState<ReplaySessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [viewLimitIdx, setViewLimitIdx] = useState<number | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);

  // Order form & confirmation modal
  const [orderSide, setOrderSide] = useState<"BUY" | "SELL">("BUY");
  const [orderQty, setOrderQty] = useState("10");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const pendingKeyRef = useRef<string>(makeIdempotencyKey());

  const loadInitial = useCallback(async () => {
    setLoadingInit(true);
    setInitError(null);
    try {
      const [instRes, evtRes, sessRes] = await Promise.all([
        apiClient.request<InstrumentItem[]>("/api/instruments"),
        apiClient.request<{ items: EventRecord[] }>("/api/events?limit=50"),
        apiClient.request<{ items: ReplayListItem[] }>("/api/replay/sessions?limit=20"),
      ]);
      setInstruments(instRes);
      setEvents(evtRes.items);
      setSavedSessions(sessRes.items);

      const stocks = instRes.filter((i) => i.instrument_type === "equity" && i.row_count > 0);
      if (stocks.length > 0 && !stocks.some((s) => s.symbol === symbol)) {
        setSymbol(stocks[0].symbol);
      }
    } catch (err) {
      setInitError(err instanceof ApiError ? err.message : "Failed to initialize replay.");
    } finally {
      setLoadingInit(false);
    }
  }, [symbol]);

  useEffect(() => {
    void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    apiClient
      .request<{ earliest_start_date: string | null; latest_end_date: string | null }>(
        `/api/instruments/${encodeURIComponent(symbol)}/replay-range`
      )
      .then((res) => {
        if (cancelled) return;
        setRangeInfo(res);
        if (!startDate && res.earliest_start_date) {
          setStartDate(res.earliest_start_date);
        }
      })
      .catch(() => {
        if (!cancelled) setRangeInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [startDate, symbol]);

  const openSession = useCallback(
    async (sessionId: string) => {
      setSessionLoading(true);
      setAutoPlay(false);
      try {
        const state = await apiClient.request<ReplaySessionState>(
          `/api/replay/sessions/${encodeURIComponent(sessionId)}`
        );
        setActiveState(state);
        setViewLimitIdx(null);
        setSearchParams({ session_id: sessionId }, { replace: true });
      } catch (err) {
        pushToast(err instanceof ApiError ? err.message : "Unable to load session.", "error");
      } finally {
        setSessionLoading(false);
      }
    },
    [pushToast, setSearchParams]
  );

  useEffect(() => {
    if (paramSessionId && !activeState) {
      void openSession(paramSessionId);
    }
  }, [activeState, openSession, paramSessionId]);

  const handleCreateSession = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await apiClient.request<ReplaySessionState>("/api/replay/sessions", {
        method: "POST",
        body: {
          symbol,
          start_date: startDate,
          benchmark_symbol: "NIFTY 50",
          event_id: eventId || null,
          starting_capital: Number(capital) || 100000,
        },
      });
      if (created.snapped_start_date_notice) {
        pushToast(created.snapped_start_date_notice, "info");
      } else {
        pushToast("Replay session started.", "success");
      }
      setActiveState(created);
      setViewLimitIdx(null);
      setSearchParams({ session_id: created.session.id }, { replace: true });
      const sessRes = await apiClient.request<{ items: ReplayListItem[] }>(
        "/api/replay/sessions?limit=20"
      );
      setSavedSessions(sessRes.items);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to start replay session.", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleAdvance = useCallback(async () => {
    if (!activeState || advancing || activeState.session.status !== "active") return;
    setAdvancing(true);
    try {
      const res = await apiClient.request<{
        session: ReplaySessionState["session"];
        new_candle: ReplayCandle;
        new_equity_point: { date: string; equity: number };
        executed_order: ReplayOrder | null;
        portfolio: ReplayPortfolio;
      }>(`/api/replay/sessions/${encodeURIComponent(activeState.session.id)}/advance`, {
        method: "POST",
        body: { expected_version: activeState.session.version },
      });

      if (res.executed_order) {
        if (res.executed_order.status === "executed") {
          pushToast(
            `${res.executed_order.side} ${res.executed_order.quantity} executed @ ${formatINR(res.executed_order.execution_price)} on ${res.executed_order.executed_date}.`,
            "success"
          );
        } else if (res.executed_order.status === "rejected") {
          pushToast(
            `Order rejected: ${res.executed_order.rejection_reason || "Validation failed"}`,
            "error"
          );
        }
      }

      setActiveState((prev) => {
        if (!prev) return prev;
        const nextCandles = [...prev.visible_candles, res.new_candle];
        const nextEq = [...prev.equity_curve, res.new_equity_point];
        const nextOrders = res.executed_order
          ? prev.orders.map((o) => (o.id === res.executed_order!.id ? res.executed_order! : o))
          : prev.orders;
        return {
          ...prev,
          session: res.session,
          portfolio: res.portfolio,
          visible_candles: nextCandles,
          equity_curve: nextEq,
          orders: nextOrders,
        };
      });
      setViewLimitIdx(null);

      if (!res.session.has_next_session || res.session.status === "completed") {
        setAutoPlay(false);
        pushToast("Reached the end of available historical data. Session completed.", "info");
      }
    } catch (err) {
      setAutoPlay(false);
      pushToast(err instanceof ApiError ? err.message : "Failed to advance session.", "error");
    } finally {
      setAdvancing(false);
    }
  }, [activeState, advancing, pushToast]);

  useEffect(() => {
    if (!autoPlay) return;
    if (!activeState || activeState.session.status !== "active" || !activeState.session.has_next_session) {
      setAutoPlay(false);
      return;
    }
    const timer = setInterval(() => {
      void handleAdvance();
    }, 1200);
    return () => clearInterval(timer);
  }, [activeState, autoPlay, handleAdvance]);

  const handleConfirmOrder = async () => {
    if (!activeState) return;
    setSubmittingOrder(true);
    try {
      const createdOrder = await apiClient.request<ReplayOrder>(
        `/api/replay/sessions/${encodeURIComponent(activeState.session.id)}/orders`,
        {
          method: "POST",
          headers: { "Idempotency-Key": pendingKeyRef.current },
          body: { side: orderSide, quantity: Number(orderQty) },
        }
      );
      pendingKeyRef.current = makeIdempotencyKey();
      setConfirmOpen(false);
      pushToast(
        `${createdOrder.side} ${createdOrder.quantity} queued — executes at next session's open.`,
        "info"
      );
      await openSession(activeState.session.id);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Order failed.", "error");
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleFinishEarly = async () => {
    if (!activeState) return;
    setAutoPlay(false);
    try {
      await apiClient.request(
        `/api/replay/sessions/${encodeURIComponent(activeState.session.id)}/finish`,
        { method: "POST" }
      );
      pushToast("Replay session completed.", "success");
      await openSession(activeState.session.id);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to finish session.", "error");
    }
  };

  const displayedCandles = useMemo(() => {
    if (!activeState) return [];
    if (viewLimitIdx === null) return activeState.visible_candles;
    return activeState.visible_candles.slice(0, Math.max(1, viewLimitIdx));
  }, [activeState, viewLimitIdx]);

  const candleOption = useMemo(
    () =>
      activeState
        ? buildReplayCandlestickOption(
            displayedCandles,
            activeState.session.symbol,
            activeState.session.start_date
          )
        : null,
    [activeState, displayedCandles]
  );

  const equityOption = useMemo(
    () => (activeState ? buildEquityCurveOption(activeState.equity_curve) : null),
    [activeState]
  );

  const orderColumns: Column<ReplayOrder>[] = [
    { key: "sub", header: "Submitted", render: (o) => o.submitted_visible_date },
    {
      key: "side",
      header: "Side",
      render: (o) => (
        <Badge tone={o.side === "BUY" ? "positive" : "negative"}>{o.side}</Badge>
      ),
    },
    { key: "qty", header: "Qty", align: "right", render: (o) => formatIndianNumber(o.quantity) },
    {
      key: "status",
      header: "Status",
      render: (o) => (
        <Badge
          tone={
            o.status === "executed"
              ? "positive"
              : o.status === "rejected"
                ? "negative"
                : "warning"
          }
        >
          {o.status}
        </Badge>
      ),
    },
    {
      key: "exec",
      header: "Exec Date / Open",
      render: (o) =>
        o.executed_date ? `${o.executed_date} @ ${formatINR(o.execution_price)}` : "Next Open",
    },
    {
      key: "pnl",
      header: "Realised P&L",
      align: "right",
      render: (o) =>
        o.realised_pnl !== null
          ? formatINR(o.realised_pnl)
          : o.rejection_reason || "—",
    },
  ];

  if (loadingInit) {
    return <Skeleton className="h-64" />;
  }

  if (initError) {
    return <ErrorState message={initError} onRetry={() => void loadInitial()} />;
  }

  const stocksWithData = instruments.filter((i) => i.instrument_type === "equity");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Start New Historical Replay"
          subtitle="Strict no-look-ahead simulator: future bars stay hidden until you advance session by session."
        >
          <form onSubmit={handleCreateSession} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Stock"
              value={symbol}
              onChange={(e) => {
                setSymbol(e.target.value);
                setStartDate("");
              }}
              options={stocksWithData.map((i) => ({
                value: i.symbol,
                label: `${i.symbol} (${i.row_count > 0 ? `${i.first_date}..${i.last_date}` : "No data"})`,
                disabled: i.row_count === 0,
              }))}
            />
            <Select
              label="Linked Event (optional)"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
              options={[
                { value: "", label: "None (free historical practice)" },
                ...events.map((ev) => ({
                  value: ev.id,
                  label: `${ev.anchor_trading_date} — ${ev.title}`,
                })),
              ]}
            />
            <Input
              type="date"
              label="Start Date"
              value={startDate}
              min={rangeInfo?.earliest_start_date ?? undefined}
              max={rangeInfo?.latest_end_date ?? undefined}
              onChange={(e) => setStartDate(e.target.value)}
              hint={
                rangeInfo?.earliest_start_date
                  ? `Available range: ${rangeInfo.earliest_start_date} to ${rangeInfo.latest_end_date}`
                  : "Import CSV price data first."
              }
              required
            />
            <Input
              type="number"
              label="Starting Capital (INR)"
              value={capital}
              min={1000}
              max={100000000}
              step={1000}
              onChange={(e) => setCapital(e.target.value)}
              required
            />
            <div className="sm:col-span-2">
              <Button
                type="submit"
                disabled={creating || !rangeInfo?.earliest_start_date}
              >
                <Plus className="h-3.5 w-3.5" />
                {creating ? "Creating session..." : "Launch Replay Session"}
              </Button>
            </div>
          </form>
        </Card>

        <Card title="Recent Sessions" subtitle="Resume or inspect saved runs">
          {savedSessions.length === 0 ? (
            <EmptyState
              title="No replay sessions yet"
              description="Create a session on the left to start paper trading."
            />
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto text-xs">
              {savedSessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void openSession(s.id)}
                  className={`flex w-full items-center justify-between rounded border px-3 py-2 text-left transition-colors ${
                    activeState?.session.id === s.id
                      ? "border-accent bg-accent-muted/40"
                      : "border-border bg-canvas hover:bg-surface-hover"
                  }`}
                >
                  <div>
                    <div className="font-semibold text-ink-primary">{s.symbol}</div>
                    <div className="text-[11px] tabular-nums text-ink-muted">
                      {s.start_date} -&gt; {s.current_visible_date}
                    </div>
                  </div>
                  <Badge tone={s.status === "completed" ? "positive" : "info"}>
                    {s.status}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      {sessionLoading ? (
        <Skeleton className="h-80" />
      ) : activeState ? (
        <>
          <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-ink-secondary">
            <span className="font-semibold text-warning">{activeState.portfolio.pnl_disclosure}</span>{" "}
            {activeState.execution_rule}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <MetricCard
              label="Visible Date"
              value={activeState.session.current_visible_date}
              hint={`Close: ${formatINR(activeState.portfolio.latest_visible_close)}`}
            />
            <MetricCard
              label="Total Equity"
              value={formatINR(activeState.portfolio.total_equity)}
              hint={`Cash: ${formatINR(activeState.portfolio.cash)}`}
            />
            <MetricCard
              label="Gross P&L"
              value={`${formatINR(activeState.portfolio.gross_pnl)} (${activeState.portfolio.gross_return_pct >= 0 ? "+" : ""}${activeState.portfolio.gross_return_pct.toFixed(2)}%)`}
              tone={activeState.portfolio.gross_pnl >= 0 ? "positive" : "negative"}
              hint="Gross, before charges"
            />
            <MetricCard
              label="Holdings"
              value={`${formatIndianNumber(activeState.portfolio.held_qty)} sh`}
              hint={`Avg Entry: ${formatINR(activeState.portfolio.avg_entry_price)}`}
            />
            <MetricCard
              label="Max Drawdown"
              value={`${activeState.portfolio.max_drawdown_pct.toFixed(2)}%`}
              hint={
                activeState.portfolio.benchmark_return_pct !== null
                  ? `${activeState.portfolio.benchmark_symbol}: ${activeState.portfolio.benchmark_return_pct.toFixed(2)}%`
                  : undefined
              }
            />
          </div>

          {activeState.session.status === "completed" && (
            <Card
              title="Replay Summary"
              subtitle="Completed session performance (Gross, before brokerage, taxes and statutory charges)"
              actions={
                <Link
                  to={`/journal?session_id=${encodeURIComponent(activeState.session.id)}&symbol=${encodeURIComponent(activeState.session.symbol)}${activeState.session.event_id ? `&event_id=${encodeURIComponent(activeState.session.event_id)}` : ""}`}
                >
                  <Button size="sm" variant="primary">
                    <BookOpen className="h-3.5 w-3.5" />
                    Write Journal Reflection
                  </Button>
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-ink-muted">Initial Capital</span>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {formatINR(activeState.portfolio.starting_capital)}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Final Equity</span>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {formatINR(activeState.portfolio.total_equity)}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">Completed Trades</span>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {activeState.portfolio.completed_trades}
                  </div>
                </div>
                <div>
                  <span className="text-ink-muted">vs {activeState.portfolio.benchmark_symbol}</span>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {activeState.portfolio.difference_pp !== null
                      ? `${activeState.portfolio.difference_pp >= 0 ? "+" : ""}${activeState.portfolio.difference_pp.toFixed(2)} pp`
                      : formatPercent(0)}
                  </div>
                </div>
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card
              className="xl:col-span-2"
              title={`${activeState.session.symbol} Candlestick Replay`}
              subtitle={`Showing ${displayedCandles.length} of ${activeState.visible_candles.length} visible bars`}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={displayedCandles.length <= 2}
                    onClick={() =>
                      setViewLimitIdx((prev) =>
                        Math.max(2, (prev ?? activeState.visible_candles.length) - 1)
                      )
                    }
                    title="Steps chart view backwards over already-seen candles only"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Previous view
                  </Button>
                  {viewLimitIdx !== null && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setViewLimitIdx(null)}
                    >
                      Snap to Latest
                    </Button>
                  )}
                  {activeState.session.status === "active" && (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={advancing || !activeState.session.has_next_session}
                        onClick={() => void handleAdvance()}
                      >
                        Next Session
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!activeState.session.has_next_session}
                        onClick={() => setAutoPlay((p) => !p)}
                      >
                        {autoPlay ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            Auto-play
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void handleFinishEarly()}
                      >
                        <Flag className="h-3.5 w-3.5" />
                        Finish
                      </Button>
                    </>
                  )}
                </div>
              }
            >
              {candleOption && (
                <ChartContainer
                  option={candleOption}
                  height={360}
                  ariaLabel={`${activeState.session.symbol} historical candlestick chart`}
                  textSummary={`Visible bars from ${displayedCandles[0]?.d} to ${displayedCandles[displayedCandles.length - 1]?.d}.`}
                />
              )}
            </Card>

            <div className="space-y-6">
              <Card
                title="Order Ticket"
                subtitle="Executes at next session's open (long-only, whole shares)"
              >
                {activeState.session.status !== "active" ? (
                  <p className="text-xs text-ink-muted">
                    This replay session is completed. Launch a new session to trade again.
                  </p>
                ) : activeState.session.pending_order_id ? (
                  <div className="rounded border border-info/40 bg-info/10 p-3 text-xs text-info">
                    One pending order is queued for the next session&apos;s open. Click{" "}
                    <strong>Next Session</strong> to execute it.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Select
                      label="Side"
                      value={orderSide}
                      onChange={(e) => setOrderSide(e.target.value as "BUY" | "SELL")}
                      options={[
                        { value: "BUY", label: "BUY (Long)" },
                        { value: "SELL", label: "SELL (Reduce / Exit)" },
                      ]}
                    />
                    <Input
                      type="number"
                      label="Quantity (Whole Shares)"
                      min={1}
                      step={1}
                      value={orderQty}
                      onChange={(e) => setOrderQty(e.target.value)}
                    />
                    <Button
                      className="w-full"
                      disabled={
                        !activeState.session.has_next_session || Number(orderQty) < 1
                      }
                      onClick={() => setConfirmOpen(true)}
                    >
                      <ShoppingCart className="h-3.5 w-3.5" />
                      Review {orderSide} Order
                    </Button>
                    <p className="text-[11px] text-ink-muted">
                      Executes at next session&apos;s open. Cash sufficiency is validated upon
                      execution without revealing next open in advance.
                    </p>
                  </div>
                )}
              </Card>

              <Card title="Equity Curve">
                {equityOption && (
                  <ChartContainer
                    option={equityOption}
                    height={200}
                    ariaLabel="Replay equity curve"
                    textSummary={`Total equity currently ${formatINR(activeState.portfolio.total_equity)}.`}
                  />
                )}
              </Card>
            </div>
          </div>

          <Card
            title="Orders &amp; Trade History"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={activeState.orders.length === 0}
                  onClick={() => {
                    downloadCsv(
                      `replay_trades_${activeState.session.symbol}_${activeState.session.start_date}.csv`,
                      [
                        "Submitted Date",
                        "Side",
                        "Quantity",
                        "Status",
                        "Executed Date",
                        "Execution Price (INR)",
                        "Realised P&L (INR)",
                        "Rejection Reason",
                      ],
                      activeState.orders.map((o) => [
                        o.submitted_visible_date,
                        o.side,
                        o.quantity,
                        o.status,
                        o.executed_date,
                        o.execution_price,
                        o.realised_pnl,
                        o.rejection_reason,
                      ])
                    );
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Trades CSV
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={activeState.equity_curve.length === 0}
                  onClick={() => {
                    downloadCsv(
                      `replay_equity_${activeState.session.symbol}_${activeState.session.start_date}.csv`,
                      ["Date", "Total Equity (INR)"],
                      activeState.equity_curve.map((pt) => [pt.date, pt.equity])
                    );
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Equity CSV
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    exportPdfReport(
                      `Historical Replay Report: ${activeState.session.symbol}`,
                      `Start ${activeState.session.start_date} • Visible ${activeState.session.current_visible_date} • Status: ${activeState.session.status}`,
                      [
                        {
                          heading: "Portfolio Summary",
                          pairs: [
                            { label: "Starting Capital", value: formatINR(activeState.portfolio.starting_capital) },
                            { label: "Total Equity", value: formatINR(activeState.portfolio.total_equity) },
                            { label: "Cash", value: formatINR(activeState.portfolio.cash) },
                            { label: "Holdings", value: `${formatIndianNumber(activeState.portfolio.held_qty)} sh` },
                            { label: "Gross P&L", value: `${formatINR(activeState.portfolio.gross_pnl)} (${activeState.portfolio.gross_return_pct.toFixed(2)}%)` },
                            { label: "Max Drawdown", value: `${activeState.portfolio.max_drawdown_pct.toFixed(2)}%` },
                          ],
                        },
                        {
                          heading: "Orders & Trade History",
                          headers: ["Submitted", "Side", "Qty", "Status", "Exec Date", "Exec Price", "Realised P&L"],
                          rows: activeState.orders.map((o) => [
                            o.submitted_visible_date,
                            o.side,
                            o.quantity,
                            o.status,
                            o.executed_date ?? "—",
                            o.execution_price !== null ? formatINR(o.execution_price) : "—",
                            o.realised_pnl !== null ? formatINR(o.realised_pnl) : o.rejection_reason || "—",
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
            }
          >
            {activeState.orders.length === 0 ? (
              <EmptyState
                title="No orders submitted"
                description="Place a BUY order above or advance bars to simulate holding cash."
              />
            ) : (
              <DataTable
                columns={orderColumns}
                rows={activeState.orders}
                rowKey={(o) => o.id}
                caption="Replay order history"
              />
            )}
          </Card>

          <Modal
            open={confirmOpen}
            onClose={() => setConfirmOpen(false)}
            title="Confirm Paper Order"
          >
            <div className="space-y-4 text-xs">
              <p className="text-ink-secondary">
                Submit <strong className="text-ink-primary">{orderSide}</strong> order for{" "}
                <strong className="text-ink-primary">{orderQty}</strong> shares of{" "}
                <strong className="text-ink-primary">{activeState.session.symbol}</strong>?
              </p>
              <div className="rounded border border-border bg-canvas p-3 text-ink-muted">
                Executes at next session&apos;s open. {activeState.portfolio.pnl_disclosure}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button disabled={submittingOrder} onClick={() => void handleConfirmOrder()}>
                  {submittingOrder ? "Submitting..." : "Confirm Order"}
                </Button>
              </div>
            </div>
          </Modal>
        </>
      ) : null}
    </div>
  );
}
