# MARKETFLOW Quantitative Methodology & Disclosures

> **Educational Simulator Notice:** MARKETFLOW is strictly for classroom and self-study education. It is not a brokerage, live trading terminal, or investment advisory service. **Historical association does not establish causation.** Past performance does not predict future outcomes.

## 1. Event Timing & Anchor Date Rules

- **Day 0 (`anchor_trading_date`):**
  - If an event occurs during NSE regular trading hours (`09:15–15:30 IST`) on a trading day, Day 0 is that trading session.
  - If an event occurs after market close (`> 15:30 IST`) or on a non-trading day (weekend or exchange holiday), Day 0 is the **next available trading session** in the instrument's price calendar.
  - Administrators may override `anchor_trading_date` with a documented `anchor_override_note`.
- **Event Window (`N`):**
  - Measured in **actual trading sessions** (row offsets `[-N, +N]` relative to Day 0), not calendar days.
  - If fewer than `N` trading sessions exist on the pre-event or post-event side, the API returns all available sessions and sets `truncated_window = true`.
- **Overlapping Events:** Any other `published` event whose `anchor_trading_date` falls within `[window_start_date, window_end_date]` (excluding the selected event itself) is listed under `overlapping_events` as a confounding-context disclosure.

## 2. Impact Explorer Metrics

All metrics use `adjusted_close` when present for the row, otherwise `close`, and report `adjustment_basis` explicitly. Any undefined or insufficient-sample metric returns `null` with an explicit reason code (never `NaN` or `Infinity`).

- **Daily Return:**
  $$R_t = \frac{P_t}{P_{t-1}} - 1$$
  Requires $P_t > 0$ and $P_{t-1} > 0$.
- **Abnormal Return (`AR[t]`):**
  $$AR_t = R_{\text{stock}, t} - R_{\text{benchmark}, t}$$
  Aligned strictly on the intersection of actual trading dates where both stock and benchmark have valid daily returns. Non-overlapping dates are excluded and counted in `excluded_paired_observations`.
- **Market-Adjusted CAR:**
  $$\text{CAR} = \sum_{t \in \text{window}} AR_t$$
  Labelled strictly as **market-adjusted CAR** (benchmark subtraction, not an OLS market-model beta-adjusted CAR).
- **Cumulative Return:**
  $$R_{\text{cum}} = \frac{P_{\text{end}}}{P_{\text{start}}} - 1$$
  Computed separately for stock and benchmark over the window, plus difference in percentage points (`pp`).
- **Relative Volume (Day 0):**
  $$\text{RelVol}_0 = \frac{V_0}{\frac{1}{20}\sum_{i=1}^{20} V_{-i}}$$
  Uses the 20 trading sessions strictly prior to Day 0 (excluding Day 0). If fewer than 20 prior sessions exist or mean volume is 0, returns `null` with `"Insufficient prior data"`.
- **Realised Volatility (Pre-Event & Post-Event):**
  Sample standard deviation (`ddof = 1`) of daily returns in `[-N, -1]` (pre) and `[0, +N]` (post) separately, plus annualised volatility ($\sigma \times \sqrt{252}$), labelled as annualised. Requires at least 3 valid return observations per side, else returns `null`.
- **Insights:** Rule-based deterministic templates using strictly associative phrasing (`"coincided with"`, `"was higher/lower"`), never causal claims.

## 3. Historical Replay Rules (No Look-Ahead)

- **Strict Time Boundary:** No API endpoint ever returns candles, benchmark returns, equity points, or summary outcomes beyond `current_visible_date`.
- **Order Timing:** One pending order per session (MVP rule). An order submitted on visible date $T$ is queued as `pending` and executed at the **OPEN price of trading session $T+1$** during `POST /api/replay/sessions/{id}/advance` inside the same Firestore transaction.
- **Constraints:** Long-only, whole shares, no short selling, no leverage. If cash is insufficient at $T+1$ open, the order is marked `rejected` with an explicit reason (never revealing $T+1$ open before advancing).
- **Cost Basis & P&L:** Weighted average entry price on buys; unchanged on partial sells; reset to 0 on full exit. All P&L values are **gross, before brokerage, STT, GST, stamp duty, and slippage**.
- **Max Drawdown:** Peak-to-trough percentage decline across the recorded `replay_equity_points` curve up to `current_visible_date`.
