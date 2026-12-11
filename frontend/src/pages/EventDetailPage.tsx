import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Activity, ArrowLeft, ExternalLink, History } from "lucide-react";
import { Badge, Button, Card, ErrorState, Skeleton } from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";
import { formatIndianNumber } from "@/lib/format";
import { formatCategoryLabel, type EventRecord } from "./EventsPage";

interface RelatedInstrument {
  symbol: string;
  name: string;
  instrument_type: string;
  first_date: string | null;
  last_date: string | null;
  row_count: number;
}

interface EventDetailResponse {
  event: EventRecord;
  related_instruments: RelatedInstrument[];
  disclaimer: string;
}

export function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [data, setData] = useState<EventDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.request<EventDetailResponse>(
        `/api/events/${encodeURIComponent(eventId)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load event details.");
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44" />
        <Skeleton className="h-32" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link to="/events" className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Event Library
        </Link>
        <ErrorState message={error || "Event not found."} onRetry={() => void load()} />
      </div>
    );
  }

  const { event, related_instruments, disclaimer } = data;
  const primaryStock =
    related_instruments.find((i) => i.instrument_type === "equity")?.symbol || "RELIANCE";

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Event Library
        </Link>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">{formatCategoryLabel(event.category)}</Badge>
          <Badge tone="positive">Published</Badge>
          <span className="text-xs tabular-nums text-ink-muted">
            Event Date: {event.event_date}
            {event.event_time_ist ? ` ${event.event_time_ist} IST` : ""}
          </span>
          <span className="text-xs tabular-nums text-accent">
            Day 0 (Anchor Trading Date): {event.anchor_trading_date}
          </span>
        </div>

        <h2 className="mt-3 text-lg font-semibold text-ink-primary">{event.title}</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
          {event.description}
        </p>

        {event.anchor_override_note && (
          <div className="mt-3 rounded border border-border bg-canvas px-3 py-2 text-xs text-ink-secondary">
            <span className="font-medium text-ink-primary">Anchor Note: </span>
            {event.anchor_override_note}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
          <div className="text-xs text-ink-secondary">
            Source:{" "}
            <a
              href={event.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
            >
              {event.source_name}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/impact?event_id=${encodeURIComponent(event.id)}&symbol=${encodeURIComponent(primaryStock)}`}
            >
              <Button variant="primary" size="sm">
                <Activity className="h-3.5 w-3.5" />
                Open in Impact Explorer
              </Button>
            </Link>
            <Link
              to={`/replay?event_id=${encodeURIComponent(event.id)}&symbol=${encodeURIComponent(primaryStock)}&start_date=${encodeURIComponent(event.anchor_trading_date)}`}
            >
              <Button variant="secondary" size="sm">
                <History className="h-3.5 w-3.5" />
                Replay from Day 0
              </Button>
            </Link>
          </div>
        </div>
      </Card>

      <Card title="Related Instruments & Market Context" subtitle="Available CSV coverage in MARKETFLOW">
        {related_instruments.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No related instruments matched active catalog symbols.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {related_instruments.map((inst) => (
              <div
                key={inst.symbol}
                className="rounded-md border border-border bg-canvas p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink-primary">{inst.symbol}</span>
                  <Badge tone="neutral">{inst.instrument_type}</Badge>
                </div>
                <div className="mt-1 text-ink-secondary">{inst.name}</div>
                <div className="mt-2 tabular-nums text-[11px] text-ink-muted">
                  {inst.first_date
                    ? `${inst.first_date} -> ${inst.last_date} (${formatIndianNumber(inst.row_count)} rows)`
                    : "No price rows imported yet"}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <p className="text-[11px] text-ink-muted">{disclaimer}</p>
    </div>
  );
}
