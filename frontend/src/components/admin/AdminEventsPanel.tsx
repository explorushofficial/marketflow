import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Edit3, Plus, Send, Sparkles, XCircle } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
  type Column,
} from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";
import { formatCategoryLabel, type EventRecord } from "@/pages/EventsPage";

const CATEGORY_OPTIONS = [
  { value: "monetary_policy", label: "Monetary Policy" },
  { value: "fiscal_policy", label: "Fiscal Policy" },
  { value: "election", label: "Election" },
  { value: "earnings", label: "Earnings" },
  { value: "regulatory", label: "Regulatory" },
  { value: "corporate_action", label: "Corporate Action" },
  { value: "macro", label: "Macro" },
];

const STATUS_TONE: Record<EventRecord["editorial_status"], "neutral" | "warning" | "positive" | "negative"> = {
  draft: "neutral",
  in_review: "warning",
  published: "positive",
  rejected: "negative",
};

export function AdminEventsPanel({ onEventsChanged }: { onEventsChanged?: () => void }) {
  const { pushToast } = useToast();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create/Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("monetary_policy");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("2025-02-07");
  const [eventTime, setEventTime] = useState("10:00");
  const [anchorDate, setAnchorDate] = useState("");
  const [anchorNote, setAnchorNote] = useState("");
  const [relatedSymbols, setRelatedSymbols] = useState("NIFTY 50, RELIANCE");
  const [sourceName, setSourceName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [saving, setSaving] = useState(false);

  // Publish modal state
  const [publishTarget, setPublishTarget] = useState<EventRecord | null>(null);
  const [verifiedChecked, setVerifiedChecked] = useState(false);
  const [reviewNote, setReviewNote] = useState("");

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<EventRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `&editorial_status=${encodeURIComponent(statusFilter)}` : "";
      const res = await apiClient.request<{ items: EventRecord[] }>(
        `/api/admin/events?limit=50${qs}`
      );
      setEvents(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load admin events.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const openCreate = () => {
    setEditingId(null);
    setTitle("");
    setCategory("monetary_policy");
    setDescription("");
    setEventDate("2025-02-07");
    setEventTime("10:00");
    setAnchorDate("");
    setAnchorNote("");
    setRelatedSymbols("NIFTY 50, RELIANCE");
    setSourceName("");
    setSourceUrl("");
    setEditorOpen(true);
  };

  const openEdit = (evt: EventRecord) => {
    setEditingId(evt.id);
    setTitle(evt.title);
    setCategory(evt.category);
    setDescription(evt.description);
    setEventDate(evt.event_date);
    setEventTime(evt.event_time_ist || "");
    setAnchorDate(evt.anchor_trading_date);
    setAnchorNote(evt.anchor_override_note || "");
    setRelatedSymbols(evt.related_symbols.join(", "));
    setSourceName(evt.source_name);
    setSourceUrl(evt.source_url);
    setEditorOpen(true);
  };

  const handleProposeAnchor = async () => {
    try {
      const res = await apiClient.request<{ anchor_trading_date: string; reason: string }>(
        "/api/admin/events/propose-anchor",
        {
          method: "POST",
          body: {
            event_date: eventDate,
            event_time_ist: eventTime.trim() || null,
            symbol: "NIFTY 50",
          },
        }
      );
      setAnchorDate(res.anchor_trading_date);
      pushToast(`Proposed Day 0: ${res.anchor_trading_date} (${res.reason})`, "info");
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to propose anchor date.", "error");
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title,
        category,
        description,
        event_date: eventDate,
        event_time_ist: eventTime.trim() || null,
        anchor_trading_date: anchorDate.trim() || null,
        anchor_override_note: anchorNote.trim() || null,
        related_symbols: relatedSymbols
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        source_name: sourceName,
        source_url: sourceUrl,
      };
      if (editingId) {
        await apiClient.request(`/api/admin/events/${encodeURIComponent(editingId)}`, {
          method: "PATCH",
          body: payload,
        });
        pushToast("Event draft updated.", "success");
      } else {
        await apiClient.request("/api/admin/events", {
          method: "POST",
          body: payload,
        });
        pushToast("Event draft created.", "success");
      }
      setEditorOpen(false);
      await loadEvents();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to save event.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitReview = async (evt: EventRecord) => {
    try {
      await apiClient.request(`/api/admin/events/${encodeURIComponent(evt.id)}/submit`, {
        method: "POST",
      });
      pushToast("Event submitted for review.", "success");
      await loadEvents();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to submit event.", "error");
    }
  };

  const handleConfirmPublish = async () => {
    if (!publishTarget) return;
    try {
      await apiClient.request(`/api/admin/events/${encodeURIComponent(publishTarget.id)}/publish`, {
        method: "POST",
        body: {
          verified_against_source: verifiedChecked,
          review_note: reviewNote.trim() || null,
        },
      });
      pushToast("Event published.", "success");
      setPublishTarget(null);
      setVerifiedChecked(false);
      setReviewNote("");
      await loadEvents();
      onEventsChanged?.();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Publish failed.", "error");
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    try {
      await apiClient.request(`/api/admin/events/${encodeURIComponent(rejectTarget.id)}/reject`, {
        method: "POST",
        body: { review_note: rejectReason },
      });
      pushToast("Event rejected.", "info");
      setRejectTarget(null);
      setRejectReason("");
      await loadEvents();
      onEventsChanged?.();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Reject failed.", "error");
    }
  };

  const columns: Column<EventRecord>[] = [
    { key: "date", header: "Date / Day 0", render: (e) => `${e.event_date} / ${e.anchor_trading_date}` },
    {
      key: "title",
      header: "Title",
      render: (e) => (
        <div>
          <div className="font-medium text-ink-primary">{e.title}</div>
          <div className="text-[11px] text-ink-muted">{formatCategoryLabel(e.category)}</div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (e) => <Badge tone={STATUS_TONE[e.editorial_status]}>{e.editorial_status}</Badge>,
    },
    {
      key: "source",
      header: "Source URL",
      render: (e) =>
        e.source_url ? (
          <span className="max-w-[180px] truncate block text-[11px] text-accent">
            {e.source_url}
          </span>
        ) : (
          <span className="text-negative text-[11px]">Missing https URL</span>
        ),
    },
    {
      key: "actions",
      header: "Workflow",
      align: "right",
      render: (e) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => openEdit(e)} aria-label="Edit event">
            <Edit3 className="h-3.5 w-3.5" />
          </Button>
          {(e.editorial_status === "draft" || e.editorial_status === "rejected") && (
            <Button size="sm" variant="secondary" onClick={() => void handleSubmitReview(e)}>
              <Send className="h-3 w-3" />
              Submit
            </Button>
          )}
          {e.editorial_status !== "published" && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setPublishTarget(e);
                setVerifiedChecked(false);
                setReviewNote("");
              }}
            >
              <CheckCircle2 className="h-3 w-3" />
              Publish
            </Button>
          )}
          {e.editorial_status !== "rejected" && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setRejectTarget(e);
                setRejectReason("");
              }}
            >
              <XCircle className="h-3 w-3" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <Card
      title="Events Editorial Workflow"
      subtitle="Verify dates, anchor trading day, and authoritative https:// sources before publishing to learners."
      actions={
        <div className="flex items-center gap-2">
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: "", label: "All statuses" },
              { value: "draft", label: "Draft" },
              { value: "in_review", label: "In Review" },
              { value: "published", label: "Published" },
              { value: "rejected", label: "Rejected" },
            ]}
          />
          <Button size="sm" variant="primary" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            New Event Draft
          </Button>
        </div>
      }
    >
      {loading ? (
        <Skeleton lines={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadEvents()} />
      ) : events.length === 0 ? (
        <EmptyState
          title="No events found"
          description="Create an event draft or run backend/scripts/seed_events_template.py to load verification templates."
        />
      ) : (
        <DataTable
          columns={columns}
          rows={events}
          rowKey={(e) => e.id}
          caption="Admin events editorial list"
        />
      )}

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? "Edit Event" : "Create Event Draft"}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={CATEGORY_OPTIONS}
            />
            <Input
              label="Related Symbols (comma separated)"
              value={relatedSymbols}
              onChange={(e) => setRelatedSymbols(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="evt-desc" className="text-xs font-medium text-ink-secondary">
              Description
            </label>
            <textarea
              id="evt-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              type="date"
              label="Event Date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              required
            />
            <Input
              label="Time IST (HH:MM)"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              placeholder="10:00"
            />
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  type="date"
                  label="Anchor Trading Date (Day 0)"
                  value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value)}
                />
              </div>
              <Button size="sm" variant="secondary" onClick={() => void handleProposeAnchor()}>
                <Sparkles className="h-3.5 w-3.5" />
                Propose
              </Button>
            </div>
          </div>
          <Input
            label="Anchor Override Note (optional)"
            value={anchorNote}
            onChange={(e) => setAnchorNote(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Source Name"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="Reserve Bank of India"
            />
            <Input
              label="Source URL (https:// required to publish)"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.rbi.org.in/..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Draft"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(publishTarget)}
        onClose={() => setPublishTarget(null)}
        title="Publish Verified Event"
      >
        {publishTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-ink-secondary">
              Publishing makes <strong className="text-ink-primary">{publishTarget.title}</strong>{" "}
              visible to all learners. Verify source URL:{" "}
              <span className="text-accent">{publishTarget.source_url || "Missing"}</span>
            </p>
            <label className="flex items-start gap-2 rounded border border-border bg-canvas p-3">
              <input
                type="checkbox"
                checked={verifiedChecked}
                onChange={(e) => setVerifiedChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-ink-primary">
                I have verified this against the source.
              </span>
            </label>
            <Input
              label="Reviewer note (optional)"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPublishTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!verifiedChecked}
                onClick={() => void handleConfirmPublish()}
              >
                Publish Event
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Event"
      >
        {rejectTarget && (
          <div className="space-y-4 text-xs">
            <Input
              label="Rejection Reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g., Unverified date or broken source URL"
              required
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRejectTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={rejectReason.trim().length < 3}
                onClick={() => void handleConfirmReject()}
              >
                Confirm Rejection
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}
