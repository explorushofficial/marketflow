# MARKETFLOW Firestore Quota Budget (Spark Free Plan)

## Spark Plan Daily Limits (No Billing Account Attached)
- **Document Reads:** 50,000 / day
- **Document Writes:** 20,000 / day
- **Document Deletes:** 20,000 / day
- **Stored Data:** 1 GiB

*(Verify current limits on the official Firebase Pricing page before production rollout.)*

## Design Optimizations Applied
1. **Yearly Bucketed `price_series` (`SYMBOL_YYYY`):** ~250 OHLCV rows per document (~25 KB) instead of 1 document per day. Reduces a 40-session Impact Explorer query from 82+ reads to **2–4 reads** (1–2 per symbol), and eliminates per-advance price reads via an in-process LRU cache keyed by `last_import_batch_id`.
2. **Singleton `meta/dataset_stats`:** Avoids `count()` or full-collection scans on every dashboard load (1 read instead of N).
3. **Cursor Pagination:** All list endpoints (`events`, `replay/sessions`, `journal`, `admin/imports`) default to 20 items (max 50).
4. **Minimal Replay Writes:** `advance` writes only `replay_sessions/{id}` (+ `replay_orders/{id}` and `replay_positions/{id}` only when an order executes) and 1 `replay_equity_points` document.

## Per-Action Read/Write Estimates

| User / Admin Action | Firestore Reads | Firestore Writes | Notes |
|---|---:|---:|---|
| Login + `POST /api/auth/bootstrap` | 1 | 0–1 | 1 write only on first-ever login |
| Dashboard Load (`GET /api/dashboard`) | ~17 | 0 | 1 stats + ~11 instruments + 5 events + 5 sessions |
| Event Library Page (`GET /api/events`) | 20 | 0 | Cursor-paginated (limit 20) |
| Event Impact Analysis (`GET /api/impact`) | 3–6 | 0 | 1 event + 2 instruments + 0–3 uncached price buckets (0 after LRU warm-up) |
| Replay Create (`POST /api/replay/sessions`) | 4 | 4 | Session + position + initial equity point + stats update |
| Replay Advance (`POST /api/replay/sessions/{id}/advance`) | 2–3 | 2–4 | Session + equity point (+ order/position if pending order executes); price bars served from LRU cache |
| Place Order (`POST /api/replay/sessions/{id}/orders`) | 3 | 2 | Idempotency check + session txn + order doc |
| Journal Save (`POST` / `PATCH /api/journal`) | 2–3 | 1 | Reference validation + journal entry write |
| Admin CSV Import (1 year, 250 rows) | 4 | 3 | Year bucket txn + instrument coverage + batch audit + stats |

## Classroom Load Budget: 30 Students × 1-Hour Session

Assume each of 30 students performs during a 1-hour lab:
- 1 Login/Bootstrap (1 read, 1 write)
- 2 Dashboard loads (34 reads)
- 3 Event Library queries (60 reads)
- 5 Impact Explorer analyses across different events/windows (avg 3 reads warm-cache = 15 reads)
- 2 Replay sessions created (8 reads, 8 writes)
- 30 Replay advances total across both sessions (75 reads, 80 writes)
- 6 Orders submitted (18 reads, 12 writes)
- 3 Journal saves/edits (9 reads, 3 writes)

| Resource | Per Student (1-hr Lab) | 30 Students Total | Daily Spark Quota | % of Daily Quota |
|---|---:|---:|---:|---:|
| **Reads** | ~220 | **~6,600** | 50,000 | **13.2%** |
| **Writes** | ~104 | **~3,120** | 20,000 | **15.6%** |
| **Deletes** | ~0–2 | **< 60** | 20,000 | **< 0.3%** |

**Result:** A full 30-student classroom session uses roughly **13% of daily reads** and **16% of daily writes**, staying comfortably below the 50% safety target (leaving room for multiple lab sections per day).
