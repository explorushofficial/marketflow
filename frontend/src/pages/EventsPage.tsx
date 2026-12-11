import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calendar, ExternalLink, LayoutGrid, List, Search } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DateRange,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  type Column,
} from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";

export interface EventRecord {
  id: string;
  title: string;
  category: string;
  description: string;
  event_date: string;
  event_time_ist: string | null;
  anchor_trading_date: string;
  anchor_override_note: string | null;
  related_symbols: string[];
  source_name: string;
  source_url: string;
  editorial_status: "draft" | "in_review" | "published" | "rejected";
  published_at: string | null;
}

const CATEGORY_OPTIONS = [
  { value: "", label: "All categories" },
  { value: "monetary_policy", label: "Monetary Policy (RBI)" },
  { value: "fiscal_policy", label: "Fiscal Policy / Budget" },
  { value: "election", label: "Elections" },
  { value: "earnings", label: "Corporate Earnings" },
  { value: "regulatory", label: "Regulatory (SEBI)" },
  { value: "corporate_action", label: "Corporate Actions" },
  { value: "macro", label: "Macroeconomic Releases" },
];

export function formatCategoryLabel(cat: string): string {
  return cat.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

export function EventsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<EventRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState<"date_desc" | "date_asc">("date_desc");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  const buildQuery = useCallback(
    (cursor?: string | null) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (category) params.set("category", category);
      if (fromDate) params.set("from_date", fromDate);
      if (toDate) params.set("to_date", toDate);
      params.set("sort", sort);
      params.set("limit", "20");
      if (cursor) params.set("cursor", cursor);
      return `/api/events?${params.toString()}`;
    },
    [q, category, fromDate, toDate, sort]
  );

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.request<{ items: EventRecord[]; next_cursor: string | null }>(
        buildQuery()
      );
      setItems(res.items);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load events.");
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchEvents();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchEvents]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await apiClient.request<{ items: EventRecord[]; next_cursor: string | null }>(
        buildQuery(nextCursor)
      );
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load additional events.");
    } finally {
      setLoadingMore(false);
    }
  };

  const columns: Column<EventRecord>[] = [
    { key: "date", header: "Event Date", render: (e) => e.event_date },
    { key: "anchor", header: "Day 0 (Anchor)", render: (e) => e.anchor_trading_date },
    {
      key: "title",
      header: "Event",
      render: (e) => (
        <div>
          <div className="font-medium text-ink-primary">{e.title}</div>
          <div className="line-clamp-1 text-[11px] text-ink-muted">{e.description}</div>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      render: (e) => <Badge tone="info">{formatCategoryLabel(e.category)}</Badge>,
    },
    {
      key: "symbols",
      header: "Instruments",
      render: (e) => (
        <span className="text-ink-secondary">
          {e.related_symbols.slice(0, 3).join(", ") || "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Analyze",
      align: "right",
      render: (e) => (
        <Link
          to={`/impact?event_id=${encodeURIComponent(e.id)}`}
          onClick={(ev) => ev.stopPropagation()}
          className="text-xs font-medium text-accent hover:underline"
        >
          Impact
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Card
        title="Published Market Events"
        subtitle="Verified macro, policy, and corporate milestones. Search filters tokens across titles, descriptions, and symbols."
        actions={
          <div className="flex items-center gap-1 rounded-md border border-border bg-canvas p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              aria-label="Card view"
              className={`rounded p-1.5 ${
                viewMode === "cards"
                  ? "bg-surface-elevated text-accent"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-label="Table view"
              className={`rounded p-1.5 ${
                viewMode === "table"
                  ? "bg-surface-elevated text-accent"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <Input
              label="Search events"
              placeholder="Search keywords (e.g., RBI, budget, election, TCS)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={CATEGORY_OPTIONS}
          />
          <Select
            label="Sort order"
            value={sort}
            onChange={(e) => setSort(e.target.value as "date_desc" | "date_asc")}
            options={[
              { value: "date_desc", label: "Newest first" },
              { value: "date_asc", label: "Oldest first" },
            ]}
          />
        </div>
        <div className="mt-3 max-w-md">
          <DateRange
            fromDate={fromDate}
            toDate={toDate}
            onFromChange={setFromDate}
            onToChange={setToDate}
            fromLabel="From event date"
            toLabel="To event date"
          />
        </div>
      </Card>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchEvents()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No published events match your filters"
          description="Published events appear here once an administrator verifies their source and completes editorial review."
          icon={<Search className="h-5 w-5" />}
          action={
            q || category || fromDate || toDate ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQ("");
                  setCategory("");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "table" ? (
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(e) => e.id}
          onRowClick={(e) => navigate(`/events/${encodeURIComponent(e.id)}`)}
          caption="Published events table"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((evt) => (
            <article
              key={evt.id}
              className="flex flex-col justify-between rounded-lg border border-border bg-surface p-4 hover:border-border-strong"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="info">{formatCategoryLabel(evt.category)}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums text-ink-muted">
                    <Calendar className="h-3 w-3" />
                    {evt.event_date} (Day 0: {evt.anchor_trading_date})
                  </span>
                </div>
                <Link
                  to={`/events/${encodeURIComponent(evt.id)}`}
                  className="mt-2.5 block text-sm font-semibold text-ink-primary hover:text-accent"
                >
                  {evt.title}
                </Link>
                <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                  {evt.description}
                </p>
                {evt.related_symbols.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {evt.related_symbols.map((sym) => (
                      <Badge key={sym} tone="neutral">
                        {sym}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
                <a
                  href={evt.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-ink-muted hover:text-ink-primary"
                >
                  <span>{evt.source_name}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <div className="flex items-center gap-3">
                  <Link
                    to={`/events/${encodeURIComponent(evt.id)}`}
                    className="font-medium text-ink-secondary hover:text-ink-primary"
                  >
                    Details
                  </Link>
                  <Link
                    to={`/impact?event_id=${encodeURIComponent(evt.id)}`}
                    className="font-medium text-accent hover:underline"
                  >
                    Impact Explorer
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {nextCursor && !loading && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingMore}
            onClick={() => void loadMore()}
          >
            {loadingMore ? "Loading..." : "Load more events"}
          </Button>
        </div>
      )}
    </div>
  );
}
