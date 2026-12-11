import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  CalendarDays,
  Database,
  History,
  Layers,
  ShieldAlert,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  MetricCard,
  Skeleton,
  type Column,
} from "@/components/ui";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient, ApiError } from "@/lib/api";
import { formatIndianNumber, formatINR } from "@/lib/format";

export interface DashboardPayload {
  total_published_events: number;
  supported_instruments: number;
  price_row_count: number;
  dataset_as_of_date: string | null;
  user_saved_sessions_count: number;
  recent_sessions: Array<{
    id: string;
    symbol: string;
    start_date: string;
    current_visible_date: string;
    status: "active" | "completed" | "abandoned";
    completed_trades: number;
    starting_capital: number;
    cash: number;
    updated_at: string;
  }>;
  recent_published_events: Array<{
    id: string;
    title: string;
    category: string;
    event_date: string;
    anchor_trading_date: string;
  }>;
  instruments: Array<{
    symbol: string;
    name: string;
    instrument_type: string;
    first_date: string | null;
    last_date: string | null;
    row_count: number;
  }>;
  coverage_summary: {
    instruments_with_data: number;
    total_instruments: number;
  };
  disclaimer: string;
}

export function DashboardPage() {
  const { profile } = useAuth();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.request<DashboardPayload>("/api/dashboard");
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState message={error || "Dashboard data unavailable."} onRetry={() => void load()} />;
  }

  const isDatabaseEmpty =
    data.price_row_count === 0 && data.total_published_events === 0;

  const instrumentColumns: Column<DashboardPayload["instruments"][number]>[] = [
    {
      key: "symbol",
      header: "Symbol",
      render: (i) => (
        <div>
          <div className="font-semibold text-ink-primary">{i.symbol}</div>
          <div className="text-[11px] text-ink-muted">{i.name}</div>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (i) => <Badge tone="neutral">{i.instrument_type}</Badge>,
    },
    {
      key: "coverage",
      header: "Coverage Window",
      render: (i) =>
        i.first_date ? `${i.first_date} -> ${i.last_date}` : <span className="text-ink-muted">No rows</span>,
    },
    {
      key: "rows",
      header: "Rows",
      align: "right",
      render: (i) => formatIndianNumber(i.row_count),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-ink-secondary">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <div>
          <span className="font-semibold text-warning">Educational Simulator Notice: </span>
          {data.disclaimer}
        </div>
      </div>

      {isDatabaseEmpty && (
        <EmptyState
          title="Dataset not yet populated"
          description={
            profile?.role === "admin"
              ? "Import historical CSV price bars and publish verified events in Data Administration to unlock Impact Explorer and Replay."
              : "No historical price series or published events have been loaded yet. Please contact your instructor or dataset administrator."
          }
          icon={<Database className="h-5 w-5" />}
          action={
            profile?.role === "admin" ? (
              <Link to="/admin">
                <Button size="sm" variant="primary">
                  Open Data Administration
                </Button>
              </Link>
            ) : undefined
          }
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Published Events"
          value={formatIndianNumber(data.total_published_events)}
          icon={<CalendarDays className="h-4 w-4" />}
          hint="Verified macro & corporate events"
        />
        <MetricCard
          label="Supported Instruments"
          value={`${data.coverage_summary.instruments_with_data} / ${data.supported_instruments}`}
          icon={<Layers className="h-4 w-4" />}
          hint="With imported CSV price bars"
        />
        <MetricCard
          label="Price Rows Stored"
          value={formatIndianNumber(data.price_row_count)}
          icon={<Activity className="h-4 w-4" />}
          hint={`Dataset as of: ${data.dataset_as_of_date || "—"}`}
        />
        <MetricCard
          label="Your Replay Sessions"
          value={formatIndianNumber(data.user_saved_sessions_count)}
          icon={<History className="h-4 w-4" />}
          hint="Saved paper-trading runs"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Recently Published Events"
          subtitle="Latest verified events ready for Event Impact Explorer"
          actions={
            <Link to="/events" className="text-xs font-medium text-accent hover:underline">
              Browse all
            </Link>
          }
        >
          {data.recent_published_events.length === 0 ? (
            <EmptyState
              title="No published events"
              description="Published events will appear here once reviewed and approved."
            />
          ) : (
            <div className="space-y-2.5 text-xs">
              {data.recent_published_events.map((ev) => (
                <Link
                  key={ev.id}
                  to={`/events/${encodeURIComponent(ev.id)}`}
                  className="flex items-center justify-between rounded-md border border-border bg-canvas px-3 py-2.5 hover:border-border-strong"
                >
                  <div>
                    <div className="font-medium text-ink-primary">{ev.title}</div>
                    <div className="mt-0.5 text-[11px] text-ink-muted">
                      Event: {ev.event_date} · Day 0: {ev.anchor_trading_date}
                    </div>
                  </div>
                  <Badge tone="info">{ev.category.replace(/_/g, " ")}</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Your Recent Replay Sessions"
          subtitle="Resume active historical simulations or review completed runs"
          actions={
            <Link to="/replay" className="text-xs font-medium text-accent hover:underline">
              Open Replay
            </Link>
          }
        >
          {data.recent_sessions.length === 0 ? (
            <EmptyState
              title="No replay sessions yet"
              description="Start a historical replay to practice trading bar-by-bar without look-ahead bias."
              action={
                <Link to="/replay">
                  <Button size="sm" variant="secondary">
                    Start Replay
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5 text-xs">
              {data.recent_sessions.map((s) => (
                <Link
                  key={s.id}
                  to={`/replay?session_id=${encodeURIComponent(s.id)}`}
                  className="flex items-center justify-between rounded-md border border-border bg-canvas px-3 py-2.5 hover:border-border-strong"
                >
                  <div>
                    <div className="font-semibold text-ink-primary">{s.symbol}</div>
                    <div className="mt-0.5 tabular-nums text-[11px] text-ink-muted">
                      {s.start_date} -&gt; {s.current_visible_date} · Cash: {formatINR(s.cash)}
                    </div>
                  </div>
                  <Badge tone={s.status === "completed" ? "positive" : "info"}>
                    {s.status}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="Instrument Coverage" subtitle="Active instruments available across Impact Explorer and Replay">
        {data.instruments.length === 0 ? (
          <EmptyState
            title="No active instruments"
            description="Seed or add instruments from Data Administration."
          />
        ) : (
          <DataTable
            columns={instrumentColumns}
            rows={data.instruments}
            rowKey={(i) => i.symbol}
            caption="Dashboard instrument coverage"
          />
        )}
      </Card>
    </div>
  );
}
