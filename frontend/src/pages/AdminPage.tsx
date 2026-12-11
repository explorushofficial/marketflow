import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Upload, Plus, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { AdminEventsPanel } from "@/components/admin/AdminEventsPanel";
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
import { formatDateISO, formatIndianNumber } from "@/lib/format";

interface InstrumentCoverage {
  symbol: string;
  name: string;
  instrument_type: "equity" | "index" | "sector_index";
  is_active: boolean;
  first_date: string | null;
  last_date: string | null;
  row_count: number;
  missing_business_days_count: number;
  sample_missing_business_days: string[];
  coverage_note: string;
}

interface InvalidRowSample {
  row_number: number;
  raw_date: string;
  reason: string;
}

interface ImportBatch {
  id: string;
  instrument_symbol: string;
  filename: string;
  source_name: string;
  source_url: string;
  adjustment_basis: "raw" | "adjusted";
  dry_run: boolean;
  status: "previewed" | "completed" | "failed";
  total_rows: number;
  new_rows: number;
  updated_rows: number;
  duplicate_rows: number;
  invalid_rows: number;
  invalid_row_samples: InvalidRowSample[];
  created_at: string;
}

interface QuotaEstimate {
  estimated_reads: number;
  estimated_writes: number;
  price_cache_hits: number;
  instance_started_at: string;
  note: string;
}

export function AdminPage({ onDataChanged }: { onDataChanged?: () => void }) {
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<"data" | "events">("data");
  const [coverage, setCoverage] = useState<InstrumentCoverage[]>([]);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [quota, setQuota] = useState<QuotaEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // CSV Import form state
  const [symbol, setSymbol] = useState("");
  const [sourceName, setSourceName] = useState("NSE Historical Data");
  const [sourceUrl, setSourceUrl] = useState("https://www.nseindia.com/");
  const [adjustmentBasis, setAdjustmentBasis] = useState<"raw" | "adjusted">("adjusted");
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [previewBatch, setPreviewBatch] = useState<ImportBatch | null>(null);

  // New instrument modal
  const [addOpen, setAddOpen] = useState(false);
  const [newSymbol, setNewSymbol] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<"equity" | "index" | "sector_index">("equity");
  const [newSector, setNewSector] = useState("");
  const [savingInst, setSavingInst] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [covRes, impRes, quotaRes] = await Promise.all([
        apiClient.request<InstrumentCoverage[]>("/api/admin/coverage"),
        apiClient.request<{ items: ImportBatch[] }>("/api/admin/imports?limit=20"),
        apiClient.request<QuotaEstimate>("/api/admin/quota-estimate"),
      ]);
      setCoverage(covRes);
      setBatches(impRes.items);
      setQuota(quotaRes);
      if (covRes.length > 0 && !symbol) {
        setSymbol(covRes[0].symbol);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runImport = async (dryRun: boolean) => {
    if (!symbol || !file) {
      pushToast("Select an instrument and CSV file first.", "error");
      return;
    }
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("symbol", symbol);
      fd.append("source_name", sourceName);
      fd.append("source_url", sourceUrl);
      fd.append("adjustment_basis", adjustmentBasis);
      fd.append("dry_run", dryRun ? "true" : "false");
      fd.append("file", file);

      const res = await apiClient.request<ImportBatch>("/api/admin/imports", {
        method: "POST",
        body: fd,
      });
      setPreviewBatch(res);
      if (dryRun) {
        pushToast(
          `Dry-run complete: ${res.new_rows} new, ${res.updated_rows} updated, ${res.duplicate_rows} duplicate, ${res.invalid_rows} invalid.`,
          "info"
        );
      } else {
        pushToast(
          `Imported ${res.new_rows} new and ${res.updated_rows} updated rows for ${res.instrument_symbol}.`,
          "success"
        );
        await loadAll();
        onDataChanged?.();
      }
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "CSV import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  const toggleInstrument = async (row: InstrumentCoverage) => {
    try {
      await apiClient.request(`/api/admin/instruments/${encodeURIComponent(row.symbol)}`, {
        method: "PATCH",
        body: { is_active: !row.is_active },
      });
      pushToast(
        `${row.symbol} ${row.is_active ? "deactivated" : "activated"}.`,
        "success"
      );
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to update instrument.", "error");
    }
  };

  const handleAddInstrument = async (e: FormEvent) => {
    e.preventDefault();
    setSavingInst(true);
    try {
      await apiClient.request("/api/admin/instruments", {
        method: "POST",
        body: {
          symbol: newSymbol,
          name: newName,
          instrument_type: newType,
          sector: newSector || null,
          exchange: "NSE",
          is_active: true,
        },
      });
      pushToast(`Added instrument ${newSymbol.toUpperCase()}.`, "success");
      setAddOpen(false);
      setNewSymbol("");
      setNewName("");
      setNewSector("");
      await loadAll();
      onDataChanged?.();
    } catch (err) {
      pushToast(err instanceof ApiError ? err.message : "Failed to add instrument.", "error");
    } finally {
      setSavingInst(false);
    }
  };

  const coverageColumns: Column<InstrumentCoverage>[] = [
    {
      key: "symbol",
      header: "Symbol",
      render: (r) => (
        <div>
          <div className="font-semibold text-ink-primary">{r.symbol}</div>
          <div className="text-[11px] text-ink-muted">{r.name}</div>
        </div>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (r) => <Badge tone="neutral">{r.instrument_type}</Badge>,
    },
    {
      key: "range",
      header: "Date Coverage",
      render: (r) =>
        r.first_date ? `${r.first_date} -> ${r.last_date}` : <span className="text-ink-muted">No rows</span>,
    },
    {
      key: "rows",
      header: "Rows",
      align: "right",
      render: (r) => formatIndianNumber(r.row_count),
    },
    {
      key: "gaps",
      header: "Weekday Gaps (Info)",
      align: "right",
      render: (r) =>
        r.missing_business_days_count > 0 ? (
          <span title={`Sample: ${r.sample_missing_business_days.join(", ")}`}>
            {formatIndianNumber(r.missing_business_days_count)}
          </span>
        ) : (
          "0"
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge tone={r.is_active ? "positive" : "negative"}>
          {r.is_active ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Action",
      align: "right",
      render: (r) => (
        <Button size="sm" variant="ghost" onClick={() => void toggleInstrument(r)}>
          {r.is_active ? "Deactivate" : "Activate"}
        </Button>
      ),
    },
  ];

  const batchColumns: Column<ImportBatch>[] = [
    { key: "date", header: "Time", render: (b) => formatDateISO(b.created_at) },
    { key: "symbol", header: "Symbol", render: (b) => b.instrument_symbol },
    { key: "file", header: "File", render: (b) => b.filename },
    {
      key: "status",
      header: "Mode",
      render: (b) => (
        <Badge tone={b.status === "completed" ? "positive" : "info"}>{b.status}</Badge>
      ),
    },
    { key: "new", header: "New", align: "right", render: (b) => formatIndianNumber(b.new_rows) },
    { key: "upd", header: "Updated", align: "right", render: (b) => formatIndianNumber(b.updated_rows) },
    { key: "dup", header: "Dup", align: "right", render: (b) => formatIndianNumber(b.duplicate_rows) },
    { key: "inv", header: "Invalid", align: "right", render: (b) => formatIndianNumber(b.invalid_rows) },
  ];

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={() => void loadAll()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex gap-2 border-b border-border pb-3">
        <Button
          size="sm"
          variant={activeTab === "data" ? "primary" : "secondary"}
          onClick={() => setActiveTab("data")}
        >
          CSV Import &amp; Coverage
        </Button>
        <Button
          size="sm"
          variant={activeTab === "events" ? "primary" : "secondary"}
          onClick={() => setActiveTab("events")}
        >
          Events Editorial
        </Button>
      </div>

      {activeTab === "events" ? (
        <AdminEventsPanel onEventsChanged={onDataChanged} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="CSV Market Data Importer"
          subtitle="Upload NSE/Yahoo historical OHLCV CSV (max 5 MB). Run dry-run validation before committing."
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Instrument"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              options={
                coverage.length > 0
                  ? coverage.map((c) => ({ value: c.symbol, label: `${c.symbol} — ${c.name}` }))
                  : [{ value: "", label: "No instruments seeded" }]
              }
            />
            <Select
              label="Adjustment Basis"
              value={adjustmentBasis}
              onChange={(e) => setAdjustmentBasis(e.target.value as "raw" | "adjusted")}
              options={[
                { value: "adjusted", label: "Adjusted Close (splits/dividends)" },
                { value: "raw", label: "Raw Exchange Close" },
              ]}
            />
            <Input
              label="Source Name"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="e.g., NSE Historical Equity Data"
            />
            <Input
              label="Source URL (https)"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://www.nseindia.com/..."
            />
          </div>

          <div className="mt-4">
            <label
              htmlFor="csv-upload"
              className="mb-1 block text-xs font-medium text-ink-secondary"
            >
              Historical OHLCV CSV File
            </label>
            <input
              id="csv-upload"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreviewBatch(null);
              }}
              className="block w-full rounded-md border border-border bg-canvas px-3 py-2 text-xs text-ink-secondary file:mr-3 file:rounded file:border-0 file:bg-surface-elevated file:px-3 file:py-1 file:text-xs file:font-medium file:text-ink-primary"
            />
            <p className="mt-1 text-[11px] text-ink-muted">
              Required columns: Date, Open, High, Low, Close, Volume (optional Adj Close).
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={importing || !file || !symbol}
              onClick={() => void runImport(true)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Validate (Dry Run)
            </Button>
            <Button
              variant="primary"
              disabled={importing || !file || !symbol}
              onClick={() => void runImport(false)}
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? "Processing..." : "Confirm & Import"}
            </Button>
          </div>

          {previewBatch && (
            <div className="mt-5 rounded-md border border-border bg-canvas p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink-primary">
                  {previewBatch.dry_run ? "Dry-Run Validation Summary" : "Import Completed"} (
                  {previewBatch.instrument_symbol})
                </span>
                <Badge tone={previewBatch.dry_run ? "info" : "positive"}>
                  {previewBatch.status}
                </Badge>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div>Total: {formatIndianNumber(previewBatch.total_rows)}</div>
                <div className="text-positive">New: {formatIndianNumber(previewBatch.new_rows)}</div>
                <div className="text-info">Updated: {formatIndianNumber(previewBatch.updated_rows)}</div>
                <div>Duplicates: {formatIndianNumber(previewBatch.duplicate_rows)}</div>
                <div className={previewBatch.invalid_rows > 0 ? "text-negative" : ""}>
                  Invalid: {formatIndianNumber(previewBatch.invalid_rows)}
                </div>
              </div>
              {previewBatch.invalid_row_samples.length > 0 && (
                <div className="mt-3 max-h-40 overflow-y-auto rounded border border-negative/30 bg-negative/5 p-2">
                  <div className="mb-1 flex items-center gap-1 font-medium text-negative">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Invalid rows (first {previewBatch.invalid_row_samples.length} shown):
                  </div>
                  <ul className="space-y-1 text-[11px] text-ink-secondary">
                    {previewBatch.invalid_row_samples.map((s) => (
                      <li key={`${s.row_number}-${s.raw_date}`}>
                        Row {s.row_number} ({s.raw_date || "blank"}): {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card
          title="Instance Quota Estimate"
          subtitle="Best-effort counter since backend instance startup"
          actions={
            <Button size="sm" variant="ghost" onClick={() => void loadAll()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          }
        >
          {quota ? (
            <div className="space-y-3 text-xs">
              <div className="flex justify-between border-b border-border/60 pb-2">
                <span className="text-ink-secondary">Estimated Firestore Reads</span>
                <span className="font-semibold tabular-nums">
                  {formatIndianNumber(quota.estimated_reads)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border/60 pb-2">
                <span className="text-ink-secondary">Estimated Firestore Writes</span>
                <span className="font-semibold tabular-nums">
                  {formatIndianNumber(quota.estimated_writes)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border/60 pb-2">
                <span className="text-ink-secondary">LRU Price Cache Hits</span>
                <span className="font-semibold tabular-nums text-accent">
                  {formatIndianNumber(quota.price_cache_hits)}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">{quota.note}</p>
            </div>
          ) : null}
        </Card>
      </div>

      <Card
        title="Instrument Coverage & Catalog"
        subtitle="Weekday gaps are informational only because NSE holidays vary each year."
        actions={
          <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Instrument
          </Button>
        }
      >
        {coverage.length === 0 ? (
          <EmptyState
            title="No instruments configured"
            description="Seed default NSE instruments via backend/scripts/seed_instruments.py or add one manually."
          />
        ) : (
          <DataTable
            columns={coverageColumns}
            rows={coverage}
            rowKey={(r) => r.symbol}
            caption="Instrument coverage table"
          />
        )}
      </Card>

      <Card title="Recent Import Batches" subtitle="Latest 20 validation previews and imports">
        {batches.length === 0 ? (
          <EmptyState
            title="No import batches yet"
            description="Upload a CSV file above to preview or import price series."
          />
        ) : (
          <DataTable
            columns={batchColumns}
            rows={batches}
            rowKey={(b) => b.id}
            caption="Import batch history"
          />
        )}
      </Card>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Instrument"
      >
        <form onSubmit={handleAddInstrument} className="space-y-3">
          <Input
            label="NSE Symbol"
            value={newSymbol}
            onChange={(e) => setNewSymbol(e.target.value)}
            placeholder="e.g., BHARTIARTL"
            required
          />
          <Input
            label="Instrument Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Bharti Airtel Ltd"
            required
          />
          <Select
            label="Type"
            value={newType}
            onChange={(e) =>
              setNewType(e.target.value as "equity" | "index" | "sector_index")
            }
            options={[
              { value: "equity", label: "Equity" },
              { value: "index", label: "Index" },
              { value: "sector_index", label: "Sector Index" },
            ]}
          />
          <Input
            label="Sector (optional)"
            value={newSector}
            onChange={(e) => setNewSector(e.target.value)}
            placeholder="Telecom"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingInst}>
              {savingInst ? "Saving..." : "Create Instrument"}
            </Button>
          </div>
        </form>
      </Modal>
        </>
      )}
    </div>
  );
}
