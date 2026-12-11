# MARKETFLOW Data Model (Cloud Firestore)

All timestamps use UTC ISO-8601 strings (`created_at`, `updated_at`), and all market/event dates use ISO-8601 calendar dates (`YYYY-MM-DD`). Every Firestore document stores its own `id` field.

## Price & Money Precision Convention

- Historical OHLCV prices in `price_series` are stored as numbers rounded to 4 decimal places (`round(val, 4)`), with volume stored as non-negative integers.
- Historical Replay portfolio accounting (cash, order cost/proceeds, average entry price, realised/unrealised P&L, total equity) uses **integer paise** (`1 INR = 100 paise`) internally in Python `Decimal` / `int` arithmetic and converts to INR rounded to 2 decimal places for API responses so float drift cannot accumulate across trades.

## Collections

### 1. `users/{uid}`
- `id` (string), `uid` (string)
- `email` (string), `display_name` (string)
- `role`: `"user"` | `"admin"` (server-controlled; never writable by clients)
- `is_active` (boolean)
- `created_at`, `updated_at` (UTC ISO strings)

### 2. `instruments/{symbol}`
- `id` (string), `symbol` (uppercase ticker, e.g. `RELIANCE`, `NIFTY 50`)
- `name` (string), `exchange` (`"NSE"`)
- `instrument_type`: `"equity"` | `"index"` | `"sector_index"`
- `sector` (string | null)
- `is_active` (boolean)
- `first_date`, `last_date` (`YYYY-MM-DD` | null), `row_count` (int)
- `created_at`, `updated_at`

### 3. `price_series/{SYMBOL_YYYY}` (Bucketed Yearly Documents)
- Document ID format: `<SANITIZED_SYMBOL>_<YYYY>` (e.g. `RELIANCE_2025`, `NIFTY_50_2025`).
- Fields:
  - `id`, `instrument_id`, `symbol`, `year` (int)
  - `adjustment_basis`: `"raw"` | `"adjusted"` | `"mixed"`
  - `source_name` (string), `source_url` (string)
  - `last_import_batch_id` (string)
  - `first_date`, `last_date` (`YYYY-MM-DD`), `row_count` (int), `updated_at`
  - `rows`: date-sorted array of `{ d, o, h, l, c, v, adj }` (`adj` optional float or null).

#### Why Per-Day Documents Were Rejected
Storing one Firestore document per instrument per trading day (`RELIANCE_2025-01-02`) causes:
- A 40-session Impact Explorer study (`-20` to `+20`) to consume **41+ document reads per symbol** (82+ reads for stock + benchmark).
- A 1-year Historical Replay session to consume **~250 reads** just to load context and advance day-by-day.
- Rapid exhaustion of the Firestore Spark free-tier **50,000 reads/day** limit in a 30-student classroom.

Bucketing into yearly documents (~250 rows/year ≈ 20–30 KB, well below Firestore's 1 MiB document limit) reduces a 40-session study or 1-year replay to **1–3 reads per symbol**, and an in-process LRU cache keyed by `(symbol, year, last_import_batch_id)` eliminates repeated reads across advances and analyses. All CSV merges run inside a Firestore transaction to prevent concurrent row loss and guarantee date deduplication.

### 4. `events/{event_id}`
- `id`, `title`, `category` (`"monetary_policy"` | `"fiscal_policy"` | `"election"` | `"earnings"` | `"regulatory"` | `"corporate_action"` | `"macro"`)
- `description`, `search_text` (lowercased title + description for prefix/token filtering)
- `event_date` (`YYYY-MM-DD`), `event_time_ist` (`HH:MM` | null), `anchor_trading_date` (`YYYY-MM-DD`), `anchor_override_note` (string | null)
- `related_symbols` (array of strings)
- `source_name`, `source_url` (https URL)
- `editorial_status`: `"draft"` | `"in_review"` | `"published"` | `"rejected"`
- `verified_against_source` (boolean), `reviewed_by` (uid | null), `review_note` (string | null), `published_at` (UTC ISO | null)
- `created_by`, `created_at`, `updated_at`

### 5. `import_batches/{batch_id}`
- `id`, `instrument_symbol`, `filename`, `source_name`, `source_url`, `adjustment_basis`
- `dry_run` (boolean), `status` (`"previewed"` | `"completed"` | `"failed"`)
- `total_rows`, `new_rows`, `updated_rows`, `duplicate_rows`, `invalid_rows` (ints)
- `invalid_row_samples` (array, max 50 items), `imported_by`, `created_at`

### 6. `replay_sessions/{session_id}`
- `id`, `user_id`, `symbol`, `benchmark_symbol` (`"NIFTY 50"`), `event_id` (string | null)
- `start_date`, `current_visible_date`, `end_date` (`YYYY-MM-DD` | null)
- `status`: `"active"` | `"completed"` | `"abandoned"`
- `version` (int, optimistic concurrency counter incremented on every transaction)
- `starting_capital_paise` (int), `cash_paise` (int), `held_qty` (int), `avg_entry_paise` (int)
- `realised_pnl_paise` (int), `completed_trades` (int), `max_drawdown_pct` (float), `peak_equity_paise` (int)
- `pending_order_id` (string | null) — MVP enforces at most one pending order at a time per session.
- `created_at`, `updated_at`

### 7. `replay_orders/{order_id}`
- `id`, `session_id`, `user_id`, `symbol`, `side` (`"BUY"` | `"SELL"`), `quantity` (int)
- `idempotency_key` (string, unique per session)
- `submitted_visible_date` (`YYYY-MM-DD`), `executed_date` (`YYYY-MM-DD` | null), `execution_price_paise` (int | null)
- `status`: `"pending"` | `"executed"` | `"rejected"` | `"cancelled"`
- `rejection_reason` (string | null), `realised_pnl_paise` (int | null)
- `created_at`, `updated_at`

### 8. `replay_positions/{session_id}`
- Snapshot document (`id = session_id`) storing `session_id`, `user_id`, `symbol`, `quantity`, `avg_entry_paise`, `updated_at`.

### 9. `replay_equity_points/{session_id}_{date}`
- `id`, `session_id`, `user_id`, `date` (`YYYY-MM-DD`), `equity_paise` (int), `cash_paise` (int), `holdings_value_paise` (int), `drawdown_pct` (float), `created_at`.

### 10. `journal_entries/{entry_id}`
- `id`, `user_id`, `title`, `hypothesis`, `expected_outcome`, `reason_for_decision`, `risk_note`
- `actual_observation`, `comparison_with_expectation`, `lessons_learned`, `alternative_actions`
- `related_event_id` (string | null), `instrument_symbol` (string | null), `replay_session_id` (string | null)
- `created_at`, `updated_at`

### 11. `meta/dataset_stats`
- Singleton counter document updated transactionally on instrument add, CSV import, event publish/unpublish, and replay session create:
  - `published_event_count`, `active_instrument_count`, `total_price_rows`, `as_of_date`, `total_replay_sessions`, `updated_at`.
