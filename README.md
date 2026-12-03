# cogxar — Industrial Motor Vibration Monitoring

Read-only web monitoring console for factory motor vibration telemetry (`mm/s` RMS), built with React, Vite, TypeScript, Recharts, ExcelJS, and Supabase.

## Features

- **Protected Read-Only Access**: Email + password sign-in via Supabase Auth. No sign-up page; accounts are provisioned by an administrator.
- **Machine-Aware Architecture**: Starts with `motor-01` and automatically surfaces a machine selector when multiple machines exist in `machines`.
- **Live Dashboard**: Visibility-aware 10 s polling (pauses when tab is hidden, cancels in-flight requests, discards stale responses), status banner, vibration limit bar, 0–100 semicircle health gauge, plain-language condition summary, runtime totals, interactive 24 h run/stop/offline timeline, latest alerts, and single prioritized freshness/connectivity banner.
- **Trends**: `1h`, `1d`, and `7d` Recharts visualizations with warning/alarm reference lines, optional `baseline_mean ± 3·baseline_std` normal band, red markers above warning, min/avg/max summary, and 7-day daily runtime bar chart.
- **History & Excel Export**: Paginated `Readings` and `Alerts` tables plus `.xlsx` workbook export (`1-minute average` or `Raw (10 s)` up to 100,000 rows).

---

## 1. Local Setup (Mock Mode)

You can preview and test every UI state (`normal`, `warning`, `alarm`, `stopped`, `offline`, `empty`, `error`) locally without a Supabase project:

```bash
npm install
cp .env.example .env
```

Set `VITE_USE_MOCK=true` in `.env` and start the dev server:

```bash
npm run dev
```

Sign in on `/login` with the prefilled mock credentials, then switch scenarios from the header dropdown or via `?mock=warning` in the URL.

---

## 2. Supabase Project Setup

1. **Create a Supabase project** (Postgres 15+).
2. **Disable public sign-ups**:
   In the Supabase Dashboard, go to **Authentication → Providers → Email** (or **Authentication → Sign In / Providers**) and disable **Allow new users to sign up**.
3. **Turn off automatic table exposure (recommended)**:
   Confirm **automatically expose new tables** is off; `supabase/schema.sql` explicitly sets `GRANT`s and RLS policies only for `authenticated`.
4. **Run the schema**:
   Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and run it.
5. **Create operator user(s)**:
   Go to **Authentication → Users → Add user** and create an email + password login for each operator.
6. **Configure frontend `.env`**:
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-key>
   VITE_USE_MOCK=false
   ```

---

## 3. Loading Dummy Data & Live Feed

Use the separate generator script (`motor_vibration_generator.py`) from a secure terminal environment (requires Python `requests` and the script's own server upload credentials — **never** place privileged server keys in the frontend `.env` or commit them):

```bash
pip install requests
# Generate or use existing CSVs in ./data, then upload:
python motor_vibration_generator.py upload --out data

# Optional: stream a simulated reading every 10 s:
python motor_vibration_generator.py live --out data
```

After uploading, run `supabase/checks.sql` in the Supabase SQL Editor to verify row counts, latest reading age, `get_machine_status('motor-01')`, `get_runtime('motor-01')`, and `get_trend('motor-01', '1d')`.

---

## 4. Development & Verification Commands

```bash
npm run dev     # Start local Vite dev server
npm test        # Run Vitest unit test suite
npm run build   # Type-check (tsc -b) and build production bundle to dist/
```

---

## 5. Deploying to Vercel or Netlify

Both `vercel.json` and `netlify.toml` are included with SPA fallback rewrites to `index.html`.

1. Connect the repository to **Vercel** or **Netlify**.
2. Build command: `npm run build` · Output directory: `dist`.
3. Set environment variables in the hosting dashboard:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_USE_MOCK=false`

---

## 6. Security Notes

- The frontend uses **only** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- Row Level Security (RLS) is enabled on `machines`, `readings`, and `alerts` with `SELECT`-only policies for `authenticated` and **no write policies**.
- `anon` and `public` privileges are revoked from tables and RPC functions; all RPC functions are `STABLE` and `SECURITY INVOKER`.
- All routes except `/login` are wrapped in `ProtectedRoute`.

---

## 7. Replacing Dummy Data with Real Motor Telemetry

Before connecting production sensors:

1. **Confirm the sensor unit**: The UI displays `APP_CONFIG.VIB_UNIT` (`mm/s` in `src/config/appConfig.ts`). Verify your sensor transmits RMS velocity in `mm/s`, or update `VIB_UNIT` in `src/config/appConfig.ts`.
2. **Update `machines` parameters in Postgres**:
   - `warn_limit` and `alarm_limit` (ISO / machine-specific vibration limits)
   - `run_threshold` (minimum vibration separating running from stopped background noise)
   - `baseline_mean` and `baseline_std` (measured during healthy steady-state operation)
   - `timezone` (IANA timezone such as `'Asia/Kolkata'` for `"Today"` and daily runtime buckets)
3. **Truncate dummy rows** in `readings` and `alerts` before starting live ingestion.

---

## 8. Notifications & Realtime Alerts

1. **Enable database notifications**:
   After running `supabase/schema.sql`, open the Supabase **SQL Editor**, paste the contents of `supabase/notifications.sql`, and run it. This enables Realtime on `public.alerts`, adds the `get_alerts_since` RPC, and installs the `create_alert_on_reading` trigger.
2. **How to test**:
   - **Mock mode**: Set `VITE_USE_MOCK=true`, sign in, and select **Mock: Demo Alerts** (`?mock=demo-alerts`) in the header to receive a simulated warning every 30 s and a critical alert every 2 min.
   - **Live Supabase feed**: Run `python motor_vibration_generator.py live --out data`, or run section 9 of `supabase/checks.sql` in the SQL Editor (inserts test readings above `alarm_limit` and verifies one alert is created with the 30-minute cooldown), then watch the header bell and toasts.
3. **Limitations**:
   - Browser notifications and in-app toasts only work while the cogxar website is open in a browser tab (they do not fire when all tabs are closed).
   - The `create_alert_on_reading()` database trigger is a **temporary stand-in** until the edge/device sends its own anomaly flag directly into `public.alerts`.

---

## 9. Score Comparison Lab ("Scores" Tab)

The Scores page allows the engineering team to evaluate **7 health-score methods** side-by-side on historical and live vibration telemetry before selecting one for permanent production monitoring.

### 9.1 Database Setup & Verification
1. Open the Supabase **SQL Editor**, paste `supabase/scores.sql`, and execute it.
   - Creates the `public.score_config` table (RLS enabled, `SELECT` only for `authenticated`).
   - Seeds a placeholder configuration row for `'motor-01'`.
   - Defines `get_score_inputs`, `get_scores`, and `get_score_series` functions (all `STABLE`, `SECURITY INVOKER`, explicit `GRANT EXECUTE` to `authenticated`).
2. Run `supabase/scores_checks.sql` in the SQL Editor:
   - Verifies the reference formula numerical checks ($v=2.06 \to 78, 81, 70, 0$ and $v=2.60 \to 61, 66, 54, 0$ within $\pm 1$).
   - Verifies consistency between `get_scores` and the latest bucket of `get_score_series` (within $\pm 2$ points).
   - Benchmarks 30-day series aggregation timing. If runtime exceeds 3.0 s on $\ge 260,000$ rows, implement a materialized view (`mv_score_series_30d`) refreshed via `pg_cron`.

### 9.2 Changing Score Tuning Parameters
All parameters live in `public.score_config` in Postgres — **never hardcoded in frontend code**. Change them directly in SQL or Table Editor:

```sql
update public.score_config
set
  k_exp = 1.6,                -- Exponential decay factor
  z_full = 1.0,               -- Z-score boundary for score = 100
  z_zero = 6.0,               -- Z-score boundary for score = 0
  w_level = 0.60,             -- Multi-factor level weight
  w_trend = 0.25,             -- Multi-factor trend weight
  w_stab = 0.15,              -- Multi-factor stability weight
  usage_penalty = 0.15,       -- Max penalty for excessive daily hours
  expected_daily_hours = 8.0, -- Normal shift operating hours
  max_daily_hours = 16.0,     -- Cap for duty-cycle excess
  trend_days_good = 30,       -- Days-to-warn for 100 trend score
  trend_days_bad = 3,         -- Days-to-warn for 0 trend score
  stab_ratio_ok = 1.5,        -- CV ratio for 100 stability score
  stab_ratio_bad = 5.0,       -- CV ratio for 0 stability score
  iso_ab = 0.71,              -- ISO Class I A/B boundary (mm/s)
  iso_bc = 1.80,              -- ISO Class I B/C boundary (mm/s)
  iso_cd = 4.50               -- ISO Class I C/D boundary (mm/s)
where machine_id = 'motor-01';
```

### 9.3 Reading the Comparison & Selecting a Method
- **Method Agreement Banner**: Automatically calculates the min, max, and spread across all numeric methods. When spread $> 25$ points, an amber warning banner highlights that **methods disagree** and identifies the highest and lowest scoring methods.
- **Method Trajectory Chart**: Multi-line Recharts view with distinctive dash patterns and line colors, end-of-line current value callouts, raw vibration on a secondary y-axis, alert markers, and gaps where the machine was stopped.
- **Evaluation Annotations**: Browser-persisted labelled time intervals (e.g., "Known healthy", "Known fault", "Maintenance done") drawn as shaded reference bands on the chart to validate which score method best correlates with ground truth.
- **Excel Export**: Generates a 4-sheet workbook (`Scores`, `Inputs & Parameters`, `Alerts`, `Annotations`) formatted as `cogxar_scores_<machine>_<range>_<yyyyMMdd_HHmm>.xlsx`.

### 9.4 Replacing Dummy Data with Real Factory Data
When transitioning from synthetic generator data to live telemetry:
1. **Confirm the vibration unit**: Verify sensor outputs RMS velocity in `mm/s` (or adjust `APP_CONFIG.VIB_UNIT`).
2. **Confirm the ISO machine class**: Default ISO boundaries (`0.71`, `1.80`, `4.50` mm/s) assume a **Class I machine** (small rigid mounts $\le 15$ kW). Confirm motor kW rating and foundation mounting with your plant lead and adjust `iso_ab`, `iso_bc`, `iso_cd` in `score_config`.
3. **Calibrate baseline and limits in `machines`**:
   - `warn_limit` and `alarm_limit`
   - `baseline_mean` and `baseline_std` (from healthy initial run period)
   - `run_threshold` (electrical noise / vibration floor when stopped)
   - `expected_daily_hours` in `score_config` (from shift schedule)
4. **Choose Dashboard Score Method**:
   Set `APP_CONFIG.DEFAULT_SCORE_METHOD` in `src/config/appConfig.ts` (default: `'anchored_zone'`). The Dashboard health gauge reads this method and refreshes on an independent 60-second cycle without overloading the 10-second vibration polling loop.
5. **Hiding the Scores Tab in Production**:
   Set `VITE_SHOW_SCORE_LAB=false` in `.env` to hide the navigation tab, disable the `/scores` route, and remove the "Compare methods" link from the Dashboard gauge.



---

## 10. Analog Physical AI 4-Bit Tag Monitoring

The website includes native telemetry support for an Analog Physical AI 4-bit tag (integer 0–15) transmitted by the edge device with each vibration reading.

> [!IMPORTANT]
> **Strict Display-Only Policy**: Tag meanings are NOT yet known. The tag is strictly for visual monitoring. The application **NEVER** interprets meanings, **NEVER** raises alerts from tags, **NEVER** invents meanings, and **NEVER** uses tag severity to alter vibration zones, ISO limits, or health scores.

### 10.1 Database Migration
1. Open the Supabase **SQL Editor**, paste `supabase/tag.sql`, and execute it.
   - Adds `tag smallint check (tag between 0 and 15)` to `public.readings`.
   - Updates `get_readings` to include the tag column.
   - Updates `get_machine_status` to include `tag: { value, ts, is_last_known }` (within 5 minutes, or falling back to 24 hours with `is_last_known = true`).
   - Installs `get_tag_summary(p_machine_id, p_range)` for operational time distribution per tag.
   - Installs `get_tag_changes(p_machine_id, p_range, p_limit)` for tag transition history.
   - Extends `get_trend` (and `get_trend_with_tag`) with `tag_mode smallint`.
   - Grants execute permissions to `authenticated` and revokes them from `anon`/`public`.
2. Run Section 10 of `supabase/checks.sql` to verify tag distributions, transitions, and trend buckets.

### 10.2 Configuring Tag Meanings (`src/config/tagLabels.ts`)
All tag metadata is centralized in a single configuration file: `src/config/tagLabels.ts`.

1. **Current State**: All 16 entries (0 to 15) are pre-filled with:
   - `label`: `"Tag <n>"`
   - `severity`: `'unknown'`
   - `description`: `"Meaning not yet defined"`
2. **When Meanings Are Confirmed**:
   Once the hardware / Physical AI team provides the confirmed specification, update the `TAG_DEFINITIONS` map in `src/config/tagLabels.ts`:
   ```ts
   // Example update once confirmed by hardware team:
   export const TAG_DEFINITIONS: Record<number, TagDefinition> = {
     0: { tag: 0, bits: '0000', label: 'Idle / Baseline', severity: 'normal', description: 'Motor idle within baseline envelope' },
     1: { tag: 1, bits: '0001', label: 'Transient Spool', severity: 'watch', description: 'Ramp-up transient detected' },
     // ...
   };
   ```
   > **Note**: Real tag meanings must always be confirmed directly with the hardware/AI team. Do not guess or extrapolate meanings.

### 10.3 Tag Operating Modes (`TAG_MODE`)
In `src/config/tagLabels.ts`, configure `TAG_MODE`:
- `'single_state'` (default): Tag 0–15 is treated as an integer state identifier.
- `'bit_flags'`: Each of the 4 bits represents an independent boolean flag (Bit 3 down to Bit 0). `BIT_FLAG_DEFINITIONS` defines placeholder names ("Bit 0" through "Bit 3") for individual bit channels.

### 10.4 Loading Demo Tag Telemetry
The telemetry generator script (`motor_vibration_generator.py`) generates a `tag` column in `data/readings.csv` (DEMO ONLY):

```bash
# Generate 30 days of readings with simulated tags:
python motor_vibration_generator.py csv --days 30 --out data

# Upload to Supabase:
python motor_vibration_generator.py upload --out data

# Run live feed with tags:
python motor_vibration_generator.py live --out data
```

### 10.5 UI Features
- **Dashboard**: "Analog Physical AI Tag" card placed directly after the Vibration gauge. Renders four bit boxes (`bit 3`..`bit 0`, filled for 1, outlined for 0), decimal, hex, label, severity badge, relative update time, "Last known tag" indicator, and a muted "Meaning not yet defined" disclaimer note. Dimmed when the motor is stopped or offline.
- **Trends**: Tag step chart (`TagStepChart`) plotting the modal tag (0–15) across time buckets, plus a horizontal distribution bar chart (`TagSummaryBarChart`) showing operational duration and percentage spent in each tag.
- **History**: "Tag" column (4-bit binary representation) in the readings table, plus a dedicated "Tag changes" tab displaying timestamps and transitions (`Tag X (bits) → Tag Y (bits)`).
- **Excel Export**: Readings sheet includes `Tag (decimal)` and `Tag (bits)` columns, accompanied by a dedicated `Tag Changes` workbook sheet.
- **Scores**: Physical AI tag shown strictly as read-only context in `InputsPanel`; never used in any health score formula.
