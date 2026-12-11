import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, Download, Edit3, ExternalLink, FileText, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";
import { downloadCsv, exportPdfReport } from "@/lib/export";
import { formatDateISO, formatINR } from "@/lib/format";
import type { EventRecord } from "./EventsPage";

interface JournalEntry {
  id: string;
  title: string;
  hypothesis: string;
  expected_outcome: string;
  reason_for_decision: string;
  risk_note: string;
  actual_observation: string;
  comparison_with_expectation: string;
  lessons_learned: string;
  alternative_actions: string;
  related_event_id: string | null;
  instrument_symbol: string | null;
  replay_session_id: string | null;
  created_at: string;
  updated_at: string;
}

interface LinkedReplayContext {
  status: string;
  symbol?: string;
  start_date?: string;
  current_visible_date?: string;
  note?: string;
  summary: {
    session_id: string;
    portfolio: {
      starting_capital: number;
      total_equity: number;
      gross_pnl: number;
      gross_return_pct: number;
      max_drawdown_pct: number;
      completed_trades: number;
      pnl_disclosure: string;
    };
  } | null;
}

interface InstrumentItem {
  symbol: string;
  name: string;
}

interface ReplayListItem {
  id: string;
  symbol: string;
  start_date: string;
  current_visible_date: string;
  status: string;
}

export function JournalPage() {
  const { pushToast } = useToast();
  const [searchParams] = useSearchParams();
  const prefillSession = searchParams.get("session_id") || "";
  const prefillSymbol = searchParams.get("symbol") || "";
  const prefillEvent = searchParams.get("event_id") || "";

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [instruments, setInstruments] = useState<InstrumentItem[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [sessions, setSessions] = useState<ReplayListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filterSymbol, setFilterSymbol] = useState("");
  const [filterEventId, setFilterEventId] = useState("");

  // Selected detail entry + linked replay context
  const [selectedDetail, setSelectedDetail] = useState<{
    entry: JournalEntry;
    linked_replay: LinkedReplayContext | null;
  } | null>(null);

  // Editor modal
  const [editorOpen, setEditorOpen] = useState(Boolean(prefillSession));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [expectedOutcome, setExpectedOutcome] = useState("");
  const [reasonForDecision, setReasonForDecision] = useState("");
  const [riskNote, setRiskNote] = useState("");
  const [actualObservation, setActualObservation] = useState("");
  const [comparisonWithExpectation, setComparisonWithExpectation] = useState("");
  const [lessonsLearned, setLessonsLearned] = useState("");
  const [alternativeActions, setAlternativeActions] = useState("");
  const [relatedEventId, setRelatedEventId] = useState(prefillEvent);
  const [instrumentSymbol, setInstrumentSymbol] = useState(prefillSymbol);
  const [replaySessionId, setReplaySessionId] = useState(prefillSession);
  const [saving, setSaving] = useState(false);

  const loadMetadataAndEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: "20" });
      if (filterSymbol) qs.set("symbol", filterSymbol);
      if (filterEventId) qs.set("event_id", filterEventId);

      const [jRes, iRes, eRes, sRes] = await Promise.all([
        apiClient.request<{ items: JournalEntry[]; next_cursor: string | null }>(
          `/api/journal?${qs.toString()}`
        ),
        apiClient.request<InstrumentItem[]>("/api/instruments"),
        apiClient.request<{ items: EventRecord[] }>("/api/events?limit=50"),
        apiClient.request<{ items: ReplayListItem[] }>("/api/replay/sessions?limit=50"),
      ]);
      setEntries(jRes.items);
      setNextCursor(jRes.next_cursor);
      setInstruments(iRes);
      setEvents(eRes.items);
      setSessions(sRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load journal.");
    } finally {
      setLoading(false);
    }
  }, [filterEventId, filterSymbol]);

  useEffect(() => {
    void loadMetadataAndEntries();
  }, [loadMetadataAndEntries]);

  const openEntryDetail = async (entryId: string) => {
    try {
      const res = await apiClient.request<{
        entry: JournalEntry;
        linked_replay: LinkedReplayContext | null;
      }>(`/api/journal/${encodeURIComponent(entryId)}`);
      setSelectedDetail(res);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to open entry.", "error");
    }
  };

  const openNewModal = () => {
    setEditingId(null);
    setTitle("");
    setHypothesis("");
    setExpectedOutcome("");
    setReasonForDecision("");
    setRiskNote("");
    setActualObservation("");
    setComparisonWithExpectation("");
    setLessonsLearned("");
    setAlternativeActions("");
    setRelatedEventId(prefillEvent);
    setInstrumentSymbol(prefillSymbol);
    setReplaySessionId(prefillSession);
    setEditorOpen(true);
  };

  const openEditModal = (entry: JournalEntry) => {
    setEditingId(entry.id);
    setTitle(entry.title);
    setHypothesis(entry.hypothesis);
    setExpectedOutcome(entry.expected_outcome);
    setReasonForDecision(entry.reason_for_decision);
    setRiskNote(entry.risk_note);
    setActualObservation(entry.actual_observation);
    setComparisonWithExpectation(entry.comparison_with_expectation);
    setLessonsLearned(entry.lessons_learned);
    setAlternativeActions(entry.alternative_actions);
    setRelatedEventId(entry.related_event_id || "");
    setInstrumentSymbol(entry.instrument_symbol || "");
    setReplaySessionId(entry.replay_session_id || "");
    setEditorOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title,
        hypothesis,
        expected_outcome: expectedOutcome,
        reason_for_decision: reasonForDecision,
        risk_note: riskNote,
        actual_observation: actualObservation,
        comparison_with_expectation: comparisonWithExpectation,
        lessons_learned: lessonsLearned,
        alternative_actions: alternativeActions,
        related_event_id: relatedEventId || null,
        instrument_symbol: instrumentSymbol || null,
        replay_session_id: replaySessionId || null,
      };
      if (editingId) {
        await apiClient.request(`/api/journal/${encodeURIComponent(editingId)}`, {
          method: "PATCH",
          body: payload,
        });
        pushToast("Journal entry updated.", "success");
      } else {
        await apiClient.request("/api/journal", {
          method: "POST",
          body: payload,
        });
        pushToast("Journal entry saved.", "success");
      }
      setEditorOpen(false);
      await loadMetadataAndEntries();
      if (editingId && selectedDetail?.entry.id === editingId) {
        await openEntryDetail(editingId);
      }
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to save entry.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entryId: string) => {
    try {
      await apiClient.request(`/api/journal/${encodeURIComponent(entryId)}`, {
        method: "DELETE",
      });
      pushToast("Journal entry deleted.", "info");
      if (selectedDetail?.entry.id === entryId) {
        setSelectedDetail(null);
      }
      await loadMetadataAndEntries();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to delete entry.", "error");
    }
  };

  const loadMore = async () => {
    if (!nextCursor) return;
    try {
      const qs = new URLSearchParams({ limit: "20", cursor: nextCursor });
      if (filterSymbol) qs.set("symbol", filterSymbol);
      if (filterEventId) qs.set("event_id", filterEventId);
      const res = await apiClient.request<{ items: JournalEntry[]; next_cursor: string | null }>(
        `/api/journal?${qs.toString()}`
      );
      setEntries((prev) => [...prev, ...res.items]);
      setNextCursor(res.next_cursor);
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to load more entries.", "error");
    }
  };

  return (
    <div className="space-y-6">
      <Card
        title="Decision Journal"
        subtitle="Record pre-trade hypotheses, risk notes, and post-replay reflections (max 5,000 chars per field)."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={entries.length === 0}
              onClick={() => {
                downloadCsv(
                  `decision_journal_${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    "Title",
                    "Instrument",
                    "Hypothesis",
                    "Expected Outcome",
                    "Reason for Decision",
                    "Risk Note",
                    "Actual Observation",
                    "Comparison with Expectation",
                    "Lessons Learned",
                    "Alternative Actions",
                    "Created At",
                  ],
                  entries.map((e) => [
                    e.title,
                    e.instrument_symbol,
                    e.hypothesis,
                    e.expected_outcome,
                    e.reason_for_decision,
                    e.risk_note,
                    e.actual_observation,
                    e.comparison_with_expectation,
                    e.lessons_learned,
                    e.alternative_actions,
                    e.created_at,
                  ])
                );
              }}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={entries.length === 0}
              onClick={() => {
                exportPdfReport(
                  "Decision Journal Report",
                  `Exported ${entries.length} investment hypothesis & reflection entries`,
                  entries.map((e) => ({
                    heading: `${e.title}${e.instrument_symbol ? ` (${e.instrument_symbol})` : ""}`,
                    pairs: [
                      { label: "Created", value: formatDateISO(e.created_at) },
                      { label: "Instrument", value: e.instrument_symbol || "—" },
                      { label: "Replay Session", value: e.replay_session_id || "—" },
                    ],
                    paragraphs: [
                      `Hypothesis: ${e.hypothesis}`,
                      `Expected Outcome: ${e.expected_outcome}`,
                      e.actual_observation ? `Actual Observation: ${e.actual_observation}` : "",
                      e.lessons_learned ? `Lessons Learned: ${e.lessons_learned}` : "",
                    ].filter(Boolean),
                  }))
                );
              }}
            >
              <FileText className="h-3.5 w-3.5" />
              Export PDF
            </Button>
            <Button size="sm" variant="primary" onClick={openNewModal}>
              <Plus className="h-3.5 w-3.5" />
              New Journal Entry
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Filter by Instrument"
            value={filterSymbol}
            onChange={(e) => setFilterSymbol(e.target.value)}
            options={[
              { value: "", label: "All instruments" },
              ...instruments.map((i) => ({ value: i.symbol, label: `${i.symbol} — ${i.name}` })),
            ]}
          />
          <Select
            label="Filter by Event"
            value={filterEventId}
            onChange={(e) => setFilterEventId(e.target.value)}
            options={[
              { value: "", label: "All events" },
              ...events.map((ev) => ({
                value: ev.id,
                label: `${ev.event_date} — ${ev.title}`,
              })),
            ]}
          />
        </div>
      </Card>

      {loading ? (
        <Skeleton lines={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadMetadataAndEntries()} />
      ) : entries.length === 0 ? (
        <EmptyState
          title="No journal entries yet"
          description="Document your thesis before advancing a replay session, then return to reflect on what happened."
          icon={<BookOpen className="h-5 w-5" />}
          action={
            <Button size="sm" variant="primary" onClick={openNewModal}>
              Write First Entry
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-1">
            {entries.map((entry) => (
              <div
                key={entry.id}
                onClick={() => void openEntryDetail(entry.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") void openEntryDetail(entry.id);
                }}
                className={`cursor-pointer rounded-lg border p-3.5 text-xs transition-colors ${
                  selectedDetail?.entry.id === entry.id
                    ? "border-accent bg-accent-muted/30"
                    : "border-border bg-surface hover:border-border-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink-primary">{entry.title}</span>
                  <span className="tabular-nums text-[11px] text-ink-muted">
                    {formatDateISO(entry.created_at)}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-ink-secondary">{entry.hypothesis}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.instrument_symbol && (
                    <Badge tone="info">{entry.instrument_symbol}</Badge>
                  )}
                  {entry.replay_session_id && <Badge tone="accent">Linked Replay</Badge>}
                </div>
              </div>
            ))}
            {nextCursor && (
              <Button variant="secondary" size="sm" className="w-full" onClick={() => void loadMore()}>
                Load more entries
              </Button>
            )}
          </div>

          <div className="lg:col-span-2">
            {selectedDetail ? (
              <Card
                title={selectedDetail.entry.title}
                subtitle={`Created ${formatDateISO(selectedDetail.entry.created_at)} · Updated ${formatDateISO(selectedDetail.entry.updated_at)}`}
                actions={
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openEditModal(selectedDetail.entry)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => void handleDelete(selectedDetail.entry.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                }
              >
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap gap-2">
                    {selectedDetail.entry.instrument_symbol && (
                      <Badge tone="info">{selectedDetail.entry.instrument_symbol}</Badge>
                    )}
                    {selectedDetail.entry.related_event_id && (
                      <Link
                        to={`/events/${encodeURIComponent(selectedDetail.entry.related_event_id)}`}
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        View Linked Event <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {selectedDetail.entry.replay_session_id && (
                      <Link
                        to={`/replay?session_id=${encodeURIComponent(selectedDetail.entry.replay_session_id)}`}
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        Open Linked Replay <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded border border-border bg-canvas p-3">
                      <div className="font-semibold text-ink-primary">Hypothesis</div>
                      <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                        {selectedDetail.entry.hypothesis}
                      </p>
                    </div>
                    <div className="rounded border border-border bg-canvas p-3">
                      <div className="font-semibold text-ink-primary">Expected Outcome</div>
                      <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                        {selectedDetail.entry.expected_outcome}
                      </p>
                    </div>
                    <div className="rounded border border-border bg-canvas p-3">
                      <div className="font-semibold text-ink-primary">Reason for Decision</div>
                      <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                        {selectedDetail.entry.reason_for_decision || "—"}
                      </p>
                    </div>
                    <div className="rounded border border-border bg-canvas p-3">
                      <div className="font-semibold text-ink-primary">Risk Note</div>
                      <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                        {selectedDetail.entry.risk_note || "—"}
                      </p>
                    </div>
                  </div>

                  {selectedDetail.linked_replay && (
                    <div className="rounded border border-border bg-surface-elevated p-3">
                      <div className="mb-1.5 font-semibold text-ink-primary">
                        Linked Replay Context ({selectedDetail.linked_replay.status})
                      </div>
                      {selectedDetail.linked_replay.summary ? (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div>
                            Final Equity:{" "}
                            {formatINR(selectedDetail.linked_replay.summary.portfolio.total_equity)}
                          </div>
                          <div>
                            Gross P&amp;L:{" "}
                            {formatINR(selectedDetail.linked_replay.summary.portfolio.gross_pnl)} (
                            {selectedDetail.linked_replay.summary.portfolio.gross_return_pct.toFixed(
                              2
                            )}
                            %)
                          </div>
                          <div>
                            Max DD:{" "}
                            {selectedDetail.linked_replay.summary.portfolio.max_drawdown_pct.toFixed(
                              2
                            )}
                            %
                          </div>
                          <div>
                            Trades:{" "}
                            {selectedDetail.linked_replay.summary.portfolio.completed_trades}
                          </div>
                        </div>
                      ) : (
                        <p className="text-ink-muted">
                          {selectedDetail.linked_replay.note ||
                            "Session is active; summary remains hidden until completion."}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="border-t border-border/70 pt-3">
                    <h4 className="mb-2 font-semibold text-ink-primary">Post-Replay Reflection</h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded border border-border bg-canvas p-3">
                        <div className="font-semibold text-ink-primary">Actual Observation</div>
                        <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                          {selectedDetail.entry.actual_observation || "—"}
                        </p>
                      </div>
                      <div className="rounded border border-border bg-canvas p-3">
                        <div className="font-semibold text-ink-primary">
                          Comparison with Expectation
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                          {selectedDetail.entry.comparison_with_expectation || "—"}
                        </p>
                      </div>
                      <div className="rounded border border-border bg-canvas p-3">
                        <div className="font-semibold text-ink-primary">Lessons Learned</div>
                        <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                          {selectedDetail.entry.lessons_learned || "—"}
                        </p>
                      </div>
                      <div className="rounded border border-border bg-canvas p-3">
                        <div className="font-semibold text-ink-primary">
                          What Could Be Done Differently
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-ink-secondary">
                          {selectedDetail.entry.alternative_actions || "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>
            ) : (
              <EmptyState
                title="Select a journal entry"
                description="Choose an entry on the left to inspect its full hypothesis, risk notes, and linked replay outcome."
              />
            )}
          </div>
        </div>
      )}

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? "Edit Journal Entry" : "New Decision Journal Entry"}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label="Instrument (optional)"
              value={instrumentSymbol}
              onChange={(e) => setInstrumentSymbol(e.target.value)}
              options={[
                { value: "", label: "None" },
                ...instruments.map((i) => ({ value: i.symbol, label: i.symbol })),
              ]}
            />
            <Select
              label="Event (optional)"
              value={relatedEventId}
              onChange={(e) => setRelatedEventId(e.target.value)}
              options={[
                { value: "", label: "None" },
                ...events.map((ev) => ({
                  value: ev.id,
                  label: `${ev.event_date} — ${ev.title}`,
                })),
              ]}
            />
            <Select
              label="Replay Session (optional)"
              value={replaySessionId}
              onChange={(e) => setReplaySessionId(e.target.value)}
              options={[
                { value: "", label: "None" },
                ...sessions.map((s) => ({
                  value: s.id,
                  label: `${s.symbol} (${s.start_date}, ${s.status})`,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="j-hypothesis" className="mb-1 block font-medium text-ink-secondary">Hypothesis *</label>
              <textarea
                id="j-hypothesis"
                rows={3}
                maxLength={5000}
                value={hypothesis}
                onChange={(e) => setHypothesis(e.target.value)}
                className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                required
              />
            </div>
            <div>
              <label htmlFor="j-expected" className="mb-1 block font-medium text-ink-secondary">
                Expected Outcome *
              </label>
              <textarea
                id="j-expected"
                rows={3}
                maxLength={5000}
                value={expectedOutcome}
                onChange={(e) => setExpectedOutcome(e.target.value)}
                className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                required
              />
            </div>
            <div>
              <label htmlFor="j-reason" className="mb-1 block font-medium text-ink-secondary">
                Reason for Decision
              </label>
              <textarea
                id="j-reason"
                rows={2}
                maxLength={5000}
                value={reasonForDecision}
                onChange={(e) => setReasonForDecision(e.target.value)}
                className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="j-risk" className="mb-1 block font-medium text-ink-secondary">Risk Note</label>
              <textarea
                id="j-risk"
                rows={2}
                maxLength={5000}
                value={riskNote}
                onChange={(e) => setRiskNote(e.target.value)}
                className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-border/70 pt-3">
            <div className="mb-2 font-semibold text-ink-primary">
              Post-Replay Reflection (complete after replay ends)
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="j-actual" className="mb-1 block font-medium text-ink-secondary">
                  Actual Observation
                </label>
                <textarea
                  id="j-actual"
                  rows={2}
                  maxLength={5000}
                  value={actualObservation}
                  onChange={(e) => setActualObservation(e.target.value)}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="j-comp" className="mb-1 block font-medium text-ink-secondary">
                  Comparison with Expectation
                </label>
                <textarea
                  id="j-comp"
                  rows={2}
                  maxLength={5000}
                  value={comparisonWithExpectation}
                  onChange={(e) => setComparisonWithExpectation(e.target.value)}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="j-lessons" className="mb-1 block font-medium text-ink-secondary">Lessons Learned</label>
                <textarea
                  id="j-lessons"
                  rows={2}
                  maxLength={5000}
                  value={lessonsLearned}
                  onChange={(e) => setLessonsLearned(e.target.value)}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="j-alt" className="mb-1 block font-medium text-ink-secondary">
                  What Could Be Done Differently
                </label>
                <textarea
                  id="j-alt"
                  rows={2}
                  maxLength={5000}
                  value={alternativeActions}
                  onChange={(e) => setAlternativeActions(e.target.value)}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Entry"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
