# MARKETFLOW Instructor & Admin Handover Guide

## 1. Demo & Admin Accounts
Never store passwords in Git. Create accounts locally or against your Firebase project via:
```bash
cd backend
# Option A: Interactive prompts (recommended)
python scripts/create_demo_user.py

# Option B: Session-scoped env vars (PowerShell example)
$env:DEMO_USER_EMAIL="student@example.com"
$env:DEMO_USER_PASSWORD="<choose-local-password>"
$env:DEMO_ADMIN_EMAIL="admin@example.com"
$env:DEMO_ADMIN_PASSWORD="<choose-local-password>"
python scripts/create_demo_user.py
```

## 2. Dataset & Event Checklist (Manual Verification Required)
MARKETFLOW ships **zero invented market prices or unverified events**. Before running a classroom session:

1. **Seed Instruments:**
   ```bash
   python backend/scripts/seed_instruments.py
   ```
   Seeds `RELIANCE`, `TCS`, `INFY`, `HDFCBANK`, `ICICIBANK`, `SBIN`, `ITC`, `LT`, `NIFTY 50`, `NIFTY BANK`, and `NIFTY IT`.
2. **Import Real Historical OHLCV CSVs (Admin UI -> Data Administration):**
   - Download official historical equity & index CSV files (e.g. from NSE India historical archives, respecting source terms).
   - Import **NIFTY 50** first (default Impact Explorer & Replay benchmark), then each equity (`RELIANCE`, `TCS`, etc.) and any optional sector indices (`NIFTY BANK`, `NIFTY IT`).
   - Always run **Validate (Dry Run)** first to inspect any invalid rows, and enter accurate `source_name` and `https://` `source_url`.
3. **Verify & Publish Events (Admin UI -> Events Editorial):**
   - Run `python backend/scripts/seed_events_template.py` to load 10 `draft` templates across 2024–2026 (RBI MPC, Union Budget, Election Result, Earnings, SEBI).
   - For each draft, replace placeholder descriptions with verified facts from authoritative sources (`rbi.org.in`, `indiabudget.gov.in`, `pib.gov.in`, `results.eci.gov.in`, `sebi.gov.in`, `nseindia.com`), supply the exact `https://` `source_url`, click **Propose** to confirm the NSE Day 0 `anchor_trading_date`, check `"I have verified this against the source."`, and publish.

## 3. Known Operational Limitations
- **Cold Starts:** Free-tier Render backends sleep after idle periods (~30–60s wakeup). Use `/health` with UptimeRobot (free plan) to keep warm during class hours.
- **In-Memory Rate Limiter & Quota Widget:** Resets whenever the backend process restarts.
- **Firestore Search:** Event Library search matches space-separated tokens over lowercased `search_text` across up to 200 date-ordered events (not a full fuzzy search engine).
