-- ============================================================================
-- cogxar – Score Comparison Lab  (scores.sql)
-- Run in the Supabase SQL editor AFTER schema.sql.
-- The website reads this data; it NEVER writes to these tables or functions.
-- All functions: STABLE, SECURITY INVOKER, no service-role key involved.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Table: score_config  (one row per machine)
--    All numeric columns are PLACEHOLDERs – tune after reviewing real data.
--    ISO 10816/20816 defaults assume Class I (rigid mount, ≤ 15 kW).
--    Ask your lead for the real motor's kW rating and mounting type, then
--    check the class against the standard. Change values here in the DB only;
--    no code change required.
-- ---------------------------------------------------------------------------
create table if not exists public.score_config (
  machine_id            text primary key references public.machines(id),
  -- Exponential decay rate k (PLACEHOLDER – higher k = steeper fall-off)
  k_exp                 numeric not null default 1.6,
  -- z-score lower bound: z ≤ z_full → score = 100 (PLACEHOLDER)
  z_full                numeric not null default 1,
  -- z-score upper bound: z ≥ z_zero → score = 0 (PLACEHOLDER)
  z_zero                numeric not null default 6,
  -- Weighted score: weight for level (vibration position) component (PLACEHOLDER)
  w_level               numeric not null default 0.60,
  -- Weighted score: weight for trend (days-to-warning) component (PLACEHOLDER)
  w_trend               numeric not null default 0.25,
  -- Weighted score: weight for stability (CV ratio) component (PLACEHOLDER)
  w_stab                numeric not null default 0.15,
  -- Runtime-adjusted: fractional score penalty when machine exceeds expected daily hours (PLACEHOLDER)
  usage_penalty         numeric not null default 0.15,
  -- Expected normal daily running hours (PLACEHOLDER – set from shift schedule)
  expected_daily_hours  numeric not null default 8,
  -- Maximum credible daily running hours; above this, full penalty applies (PLACEHOLDER)
  max_daily_hours       numeric not null default 16,
  -- Trend score: days-to-warning ≥ this → trend score = 100 (PLACEHOLDER)
  trend_days_good       numeric not null default 30,
  -- Trend score: days-to-warning ≤ this → trend score = 0 (PLACEHOLDER)
  trend_days_bad        numeric not null default 3,
  -- Stability score: cv_now/cv_base ≤ this → stability score = 100 (PLACEHOLDER)
  stab_ratio_ok         numeric not null default 1.5,
  -- Stability score: cv_now/cv_base ≥ this → stability score = 0 (PLACEHOLDER)
  stab_ratio_bad        numeric not null default 5,
  -- ISO 10816/20816 Class I A/B boundary in mm/s
  -- PLACEHOLDER – assumes Class I (rigid mount, ≤ 15 kW). Confirm machine class.
  iso_ab                numeric not null default 0.71,
  -- ISO 10816/20816 Class I B/C boundary in mm/s (PLACEHOLDER)
  iso_bc                numeric not null default 1.8,
  -- ISO 10816/20816 Class I C/D boundary in mm/s (PLACEHOLDER)
  iso_cd                numeric not null default 4.5
);

-- RLS – authenticated users can SELECT; nobody can write through the website
alter table public.score_config enable row level security;

drop policy if exists score_config_select_authenticated on public.score_config;
create policy score_config_select_authenticated
  on public.score_config
  for select
  to authenticated
  using (true);

-- Explicit grants (auto-expose new tables = OFF)
revoke all on public.score_config from anon, public;
grant usage on schema public to authenticated;   -- idempotent
grant select on public.score_config to authenticated;

-- Seed placeholder row for motor-01
insert into public.score_config (machine_id)
values ('motor-01')
on conflict (machine_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. get_score_inputs(p_machine_id, p_at)  →  jsonb
--    Computes every raw input value used by all score methods.
--    p_at defaults to now() so the website can call it without arguments.
-- ---------------------------------------------------------------------------
create or replace function public.get_score_inputs(
  p_machine_id text,
  p_at         timestamptz default now()
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  c_rep_window      constant interval := interval '5 minutes';
  c_fallback_window constant interval := interval '24 hours';
  c_trend_days      constant int      := 7;
  c_cv_window       constant interval := interval '60 minutes';
  c_min_cv_samples  constant int      := 30;
  c_max_sample_gap  constant numeric  := 30.0;  -- seconds

  v_machine       public.machines%rowtype;
  v_config        public.score_config%rowtype;
  v_b             numeric;
  v_sd            numeric;
  v_w             numeric;
  v_a             numeric;
  v_cv_base       numeric;
  v_rep_value     numeric := null;
  v_is_last_known boolean := false;
  v_is_running    boolean := false;
  v_last_run_ts   timestamptz;
  v_latest_ts     timestamptz;
  v_latest_vib    numeric;
  v_slope_per_day numeric := null;
  v_cv_now        numeric := null;
  v_avg_daily_h   numeric := null;
begin
  select * into v_machine
  from public.machines
  where id = p_machine_id;
  if not found then return null; end if;

  select * into v_config
  from public.score_config
  where machine_id = p_machine_id;
  -- OK if missing – scores will use built-in defaults

  -- Latest reading at or before p_at
  select r.ts, r.vib_rms
  into v_latest_ts, v_latest_vib
  from public.readings r
  where r.machine_id = p_machine_id
    and r.ts <= p_at
  order by r.ts desc
  limit 1;

  if v_latest_ts is null then return null; end if;

  v_is_running := v_latest_vib >= v_machine.run_threshold;

  -- Representative value: 5-min median of running samples
  if v_is_running then
    select round(percentile_cont(0.5) within group (order by r.vib_rms)::numeric, 3)
    into v_rep_value
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_latest_ts - c_rep_window)
      and r.ts <= v_latest_ts
      and r.vib_rms >= v_machine.run_threshold;
    v_is_last_known := false;
  else
    -- Fallback: 5-min median around last running timestamp in past 24 h
    select max(r.ts)
    into v_last_run_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (p_at - c_fallback_window)
      and r.ts <= p_at
      and r.vib_rms >= v_machine.run_threshold;

    if v_last_run_ts is not null then
      select round(percentile_cont(0.5) within group (order by r.vib_rms)::numeric, 3)
      into v_rep_value
      from public.readings r
      where r.machine_id = p_machine_id
        and r.ts >= (v_last_run_ts - c_rep_window)
        and r.ts <= v_last_run_ts
        and r.vib_rms >= v_machine.run_threshold;
      v_is_last_known := true;
    end if;
  end if;

  -- Derived limits (guard against missing / inverted baseline)
  v_b  := least(
    coalesce(v_machine.baseline_mean, 0.5 * v_machine.warn_limit),
    0.8 * v_machine.warn_limit
  );
  v_sd       := greatest(coalesce(v_machine.baseline_std, 0.05), 0.01);
  v_w        := v_machine.warn_limit;
  v_a        := v_machine.alarm_limit;
  v_cv_base  := v_sd / nullif(v_b, 0);

  -- Slope from daily medians over last 7 days (need >= 3 days)
  with daily_medians as (
    select
      (r.ts at time zone v_machine.timezone)::date as d,
      percentile_cont(0.5) within group (order by r.vib_rms) as med_vib
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (p_at - make_interval(days => c_trend_days))
      and r.ts <= p_at
      and r.vib_rms >= v_machine.run_threshold
    group by 1
  ),
  indexed as (
    select med_vib, (d - min(d) over ())::numeric as day_x
    from daily_medians
  )
  select
    case when count(*) >= 3
      then round(regr_slope(med_vib, day_x)::numeric, 5)
      else null
    end
  into v_slope_per_day
  from indexed;

  -- cv_now: stddev_pop / avg of running samples in last 60 min
  with cv_samples as (
    select r.vib_rms
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (p_at - c_cv_window)
      and r.ts <= p_at
      and r.vib_rms >= v_machine.run_threshold
  )
  select
    case when count(*) >= c_min_cv_samples
      then round(
        (stddev_pop(vib_rms) / nullif(avg(vib_rms), 0))::numeric, 5
      )
      else null
    end
  into v_cv_now
  from cv_samples;

  -- avg_daily_h: average running hours per day (past 7 days; days with > 1 h only)
  with windowed as (
    select
      r.ts,
      r.vib_rms,
      lead(r.ts) over (order by r.ts) as next_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (p_at - make_interval(days => c_trend_days))
      and r.ts <= p_at
  ),
  per_day as (
    select
      (w.ts at time zone v_machine.timezone)::date as d,
      sum(least(extract(epoch from (w.next_ts - w.ts)), c_max_sample_gap)) as run_s
    from windowed w
    where w.next_ts is not null
      and w.vib_rms >= v_machine.run_threshold
    group by 1
  )
  select
    case when count(*) filter (where run_s > 3600) > 0
      then round(avg(run_s / 3600.0) filter (where run_s > 3600)::numeric, 2)
      else null
    end
  into v_avg_daily_h
  from per_day;

  return jsonb_build_object(
    'v',              v_rep_value,
    'b',              v_b,
    'sd',             v_sd,
    'w',              v_w,
    'a',              v_a,
    'cv_base',        v_cv_base,
    'slope_per_day',  v_slope_per_day,
    'cv_now',         v_cv_now,
    'avg_daily_h',    v_avg_daily_h,
    'is_last_known',  v_is_last_known,
    'is_running',     v_is_running,
    'config',         case when found then to_jsonb(v_config) else null end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. get_scores(p_machine_id, p_at)
--    Returns one row per method (+ iso_zone).
--    Scores: 0–100 integer; zone: green/amber/red (or letter for iso_zone).
--    formula column: short human-readable string for the UI.
-- ---------------------------------------------------------------------------
create or replace function public.get_scores(
  p_machine_id text,
  p_at         timestamptz default now()
)
returns table(method text, score numeric, zone text, note text, formula text)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  -- Inputs
  v_v            numeric;
  v_b            numeric;
  v_sd           numeric;
  v_w            numeric;
  v_a            numeric;
  v_cv_base      numeric;
  v_slope        numeric;
  v_cv_now       numeric;
  v_avg_daily_h  numeric;
  v_is_last_known boolean;
  v_is_running    boolean;

  -- Config defaults (overridden by score_config row if present)
  v_k_exp            numeric := 1.6;
  v_z_full           numeric := 1;
  v_z_zero           numeric := 6;
  v_w_level          numeric := 0.60;
  v_w_trend          numeric := 0.25;
  v_w_stab           numeric := 0.15;
  v_usage_penalty    numeric := 0.15;
  v_expected_daily_h numeric := 8;
  v_max_daily_h      numeric := 16;
  v_trend_days_good  numeric := 30;
  v_trend_days_bad   numeric := 3;
  v_stab_ratio_ok    numeric := 1.5;
  v_stab_ratio_bad   numeric := 5;
  v_iso_ab           numeric := 0.71;
  v_iso_bc           numeric := 1.8;
  v_iso_cd           numeric := 4.5;

  -- Intermediates
  v_ratio          numeric;
  v_original       numeric;
  v_anchored       numeric;
  v_exponential    numeric;
  v_z              numeric;
  v_zscore         numeric;
  v_trend_score    numeric;
  v_stab_score     numeric;
  v_wl             numeric;
  v_wt             numeric;
  v_ws             numeric;
  v_wsum           numeric;
  v_weighted       numeric;
  v_runtime_adj    numeric;
  v_days_to_warn   numeric;
  v_r              numeric;
  v_weighted_note  text;
  v_runtime_note   text;
  v_lk_note        text;

  v_cfg    public.score_config%rowtype;
  v_inputs jsonb;
begin
  -- Load inputs
  v_inputs := public.get_score_inputs(p_machine_id, p_at);
  if v_inputs is null then
    method := 'all'; score := null; zone := 'grey';
    note := 'No data for this machine'; formula := null;
    return next;
    return;
  end if;

  v_v            := (v_inputs->>'v')::numeric;
  v_b            := (v_inputs->>'b')::numeric;
  v_sd           := (v_inputs->>'sd')::numeric;
  v_w            := (v_inputs->>'w')::numeric;
  v_a            := (v_inputs->>'a')::numeric;
  v_cv_base      := (v_inputs->>'cv_base')::numeric;
  v_slope        := (v_inputs->>'slope_per_day')::numeric;
  v_cv_now       := (v_inputs->>'cv_now')::numeric;
  v_avg_daily_h  := (v_inputs->>'avg_daily_h')::numeric;
  v_is_last_known:= (v_inputs->>'is_last_known')::boolean;
  v_is_running   := (v_inputs->>'is_running')::boolean;

  -- Load config (override defaults)
  select * into v_cfg from public.score_config where machine_id = p_machine_id;
  if found then
    v_k_exp           := coalesce(v_cfg.k_exp,              v_k_exp);
    v_z_full          := coalesce(v_cfg.z_full,             v_z_full);
    v_z_zero          := coalesce(v_cfg.z_zero,             v_z_zero);
    v_w_level         := coalesce(v_cfg.w_level,            v_w_level);
    v_w_trend         := coalesce(v_cfg.w_trend,            v_w_trend);
    v_w_stab          := coalesce(v_cfg.w_stab,             v_w_stab);
    v_usage_penalty   := coalesce(v_cfg.usage_penalty,      v_usage_penalty);
    v_expected_daily_h:= coalesce(v_cfg.expected_daily_hours, v_expected_daily_h);
    v_max_daily_h     := coalesce(v_cfg.max_daily_hours,    v_max_daily_h);
    v_trend_days_good := coalesce(v_cfg.trend_days_good,    v_trend_days_good);
    v_trend_days_bad  := coalesce(v_cfg.trend_days_bad,     v_trend_days_bad);
    v_stab_ratio_ok   := coalesce(v_cfg.stab_ratio_ok,      v_stab_ratio_ok);
    v_stab_ratio_bad  := coalesce(v_cfg.stab_ratio_bad,     v_stab_ratio_bad);
    v_iso_ab          := coalesce(v_cfg.iso_ab,             v_iso_ab);
    v_iso_bc          := coalesce(v_cfg.iso_bc,             v_iso_bc);
    v_iso_cd          := coalesce(v_cfg.iso_cd,             v_iso_cd);
  end if;

  v_lk_note := case when v_is_last_known
    then ' (last known – motor not currently running)'
    else ''
  end;

  -- Handle no running samples
  if v_v is null then
    for method, formula in
      values
        ('original_linear',  '100 × (1 − clamp((v − b) / (a − b), 0, 1))'),
        ('anchored_zone',    'piecewise: 100→60 (b..w), 60→20 (w..a), 20→0 (a..1.5a)'),
        ('exponential',      '100 × exp(−k × max(0, (v − b) / (a − b)))'),
        ('zscore',           'z = (v − b) / sd; 100 if z ≤ z_full; 0 if z ≥ z_zero'),
        ('weighted',         'w_level × anchored + w_trend × trend_score + w_stab × stab_score'),
        ('runtime_adjusted', 'anchored_zone × (1 − usage_penalty × clamp(excess_h / range_h, 0, 1))')
    loop
      score := null; zone := 'grey';
      note := 'No running samples available';
      return next;
    end loop;
    method := 'iso_zone'; score := null; zone := 'grey';
    note := 'No running samples available';
    formula := 'ISO 10816/20816 zone letter: A < iso_ab < B < iso_bc < C < iso_cd < D';
    return next;
    return;
  end if;

  -- Shared ratio (clamped)
  v_ratio := case when v_a > v_b
    then least(1.0, greatest(0.0, (v_v - v_b) / (v_a - v_b)))
    else 0.0
  end;

  -- 1. original_linear -------------------------------------------------------
  v_original := round(100.0 * (1.0 - v_ratio));

  method  := 'original_linear';
  score   := v_original;
  zone    := case when v_original >= 60 then 'green' when v_original >= 20 then 'amber' else 'red' end;
  note    := 'Linear interpolation from baseline to alarm limit' || v_lk_note;
  formula := '100 × (1 − clamp((v − b) / (a − b), 0, 1))';
  return next;

  -- 2. anchored_zone (piecewise) --------------------------------------------
  v_anchored := case
    when v_v <= v_b          then 100.0
    when v_v < v_w           then 100.0 - 40.0 * (v_v - v_b) / (v_w - v_b)
    when v_v < v_a           then 60.0  - 40.0 * (v_v - v_w) / (v_a - v_w)
    when v_v < 1.5 * v_a     then 20.0  - 20.0 * (v_v - v_a) / (0.5 * v_a)
    else 0.0
  end;
  v_anchored := round(least(100.0, greatest(0.0, v_anchored)));

  method  := 'anchored_zone';
  score   := v_anchored;
  zone    := case when v_anchored >= 60 then 'green' when v_anchored >= 20 then 'amber' else 'red' end;
  note    := 'Piecewise linear across vibration zones' || v_lk_note;
  formula := 'piecewise: 100→60 (b..w), 60→20 (w..a), 20→0 (a..1.5a)';
  return next;

  -- 3. exponential -----------------------------------------------------------
  v_exponential := round(
    least(100.0, greatest(0.0, 100.0 * exp(-v_k_exp * greatest(0.0, v_ratio))))
  );

  method  := 'exponential';
  score   := v_exponential;
  zone    := case when v_exponential >= 60 then 'green' when v_exponential >= 20 then 'amber' else 'red' end;
  note    := format('k = %s', v_k_exp) || v_lk_note;
  formula := '100 × exp(−k × max(0, (v − b) / (a − b)))';
  return next;

  -- 4. zscore ----------------------------------------------------------------
  v_z := (v_v - v_b) / nullif(v_sd, 0);
  v_zscore := case
    when v_z is null       then null
    when v_z <= v_z_full   then 100.0
    when v_z >= v_z_zero   then 0.0
    else round(100.0 * (1.0 - (v_z - v_z_full) / (v_z_zero - v_z_full)))
  end;
  if v_zscore is not null then
    v_zscore := least(100.0, greatest(0.0, v_zscore));
  end if;

  method  := 'zscore';
  score   := v_zscore;
  zone    := case
    when v_zscore is null then 'grey'
    when v_zscore >= 60   then 'green'
    when v_zscore >= 20   then 'amber'
    else 'red'
  end;
  note    := format('z = %.2f (sd = %s, z_full = %s, z_zero = %s)',
               coalesce(v_z, 0), v_sd, v_z_full, v_z_zero) || v_lk_note;
  formula := 'z = (v − b) / sd; 100 if z ≤ z_full; 0 if z ≥ z_zero; linear between';
  return next;

  -- 5. weighted --------------------------------------------------------------
  -- trend_score (always defined: null slope → assume 100 when v < w)
  if v_v >= v_w then
    v_trend_score := 0.0;
  elsif v_slope is null or v_slope <= 0 then
    v_trend_score := 100.0;
  else
    v_days_to_warn := (v_w - v_v) / v_slope;
    v_trend_score := case
      when v_days_to_warn >= v_trend_days_good then 100.0
      when v_days_to_warn <= v_trend_days_bad  then 0.0
      else round(100.0 * (v_days_to_warn - v_trend_days_bad)
                       / (v_trend_days_good - v_trend_days_bad))
    end;
  end if;

  -- stability_score (null when cv_now unavailable)
  if v_cv_now is not null and v_cv_base is not null and v_cv_base > 0 then
    v_r := v_cv_now / v_cv_base;
    v_stab_score := case
      when v_r <= v_stab_ratio_ok  then 100.0
      when v_r >= v_stab_ratio_bad then 0.0
      else round(100.0 * (1.0 - (v_r - v_stab_ratio_ok)
                               / (v_stab_ratio_bad - v_stab_ratio_ok)))
    end;
    v_stab_score := least(100.0, greatest(0.0, v_stab_score));
  else
    v_stab_score := null;
  end if;

  -- Weights with renormalization when stab is missing
  v_wl   := v_w_level;
  v_wt   := v_w_trend;  -- always present (defaults to 100 when slope null)
  v_ws   := case when v_stab_score is not null then v_w_stab else 0.0 end;
  v_wsum := v_wl + v_wt + v_ws;

  v_weighted_note := case when v_ws = 0
    then 'Stability component dropped (< 30 running samples in last 60 min). Weights renormalized.'
    else format('All components: level w=%.2f, trend w=%.2f, stability w=%.2f',
                v_wl, v_wt, v_ws)
  end;

  v_weighted := round(
    (v_wl * v_anchored + v_wt * coalesce(v_trend_score, 0)
     + v_ws * coalesce(v_stab_score, 0))
    / nullif(v_wsum, 0)
  );
  v_weighted := least(100.0, greatest(0.0, coalesce(v_weighted, 0)));

  method  := 'weighted';
  score   := v_weighted;
  zone    := case when v_weighted >= 60 then 'green' when v_weighted >= 20 then 'amber' else 'red' end;
  note    := v_weighted_note || v_lk_note;
  formula := 'w_level × anchored + w_trend × trend_score + w_stab × stab_score';
  return next;

  -- 6. runtime_adjusted ------------------------------------------------------
  if v_avg_daily_h is null then
    v_runtime_adj  := v_anchored;
    v_runtime_note := 'No runtime data available; equals anchored_zone.';
  else
    v_runtime_adj := round(
      v_anchored * (1.0 - v_usage_penalty *
        least(1.0, greatest(0.0,
          (v_avg_daily_h - v_expected_daily_h)
          / nullif(v_max_daily_h - v_expected_daily_h, 0)
        ))
      )
    );
    v_runtime_adj  := least(100.0, greatest(0.0, coalesce(v_runtime_adj, 0)));
    v_runtime_note := format('avg %.1f h/day (expected %s h, max %s h)',
                             v_avg_daily_h, v_expected_daily_h, v_max_daily_h);
  end if;

  method  := 'runtime_adjusted';
  score   := v_runtime_adj;
  zone    := case when v_runtime_adj >= 60 then 'green' when v_runtime_adj >= 20 then 'amber' else 'red' end;
  note    := v_runtime_note || v_lk_note;
  formula := 'anchored_zone × (1 − usage_penalty × clamp((avg_h − exp_h) / (max_h − exp_h), 0, 1))';
  return next;

  -- 7. iso_zone (letter only, no numeric score) ------------------------------
  method  := 'iso_zone';
  score   := null;
  zone    := case
    when v_v < v_iso_ab then 'A'
    when v_v < v_iso_bc then 'B'
    when v_v < v_iso_cd then 'C'
    else 'D'
  end;
  note    := format(
    'v = %.3f mm/s; boundaries A/B = %.2f, B/C = %.2f, C/D = %.2f (Class I – PLACEHOLDER)',
    v_v, v_iso_ab, v_iso_bc, v_iso_cd
  ) || v_lk_note;
  formula := 'ISO 10816/20816 zone letter: A < iso_ab < B < iso_bc < C < iso_cd < D';
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. get_score_series(p_machine_id, p_range, p_bin_seconds)
--    Returns (bucket, method, score) in long format.
--    p_range: '1d' | '7d' | '30d'
--    Default bins: 1d → 600 s, 7d → 3600 s, 30d → 7200 s
--    NULL score = no running samples in that bucket (chart shows a gap).
--    Uses the same formulas as get_scores via set-based SQL (no per-row loops).
-- ---------------------------------------------------------------------------
create or replace function public.get_score_series(
  p_machine_id  text,
  p_range       text,
  p_bin_seconds int default null
)
returns table(bucket timestamptz, method text, score numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now         timestamptz := now();
  v_lookback    interval;
  v_bin_s       int;
  v_machine     public.machines%rowtype;
  v_cfg         public.score_config%rowtype;
  v_b           numeric;
  v_sd          numeric;
  v_w           numeric;
  v_a           numeric;
  v_cv_base     numeric;

  -- Config values (same defaults as get_scores)
  v_k_exp            numeric := 1.6;
  v_z_full           numeric := 1;
  v_z_zero           numeric := 6;
  v_w_level          numeric := 0.60;
  v_w_trend          numeric := 0.25;
  v_w_stab           numeric := 0.15;
  v_usage_penalty    numeric := 0.15;
  v_expected_daily_h numeric := 8;
  v_max_daily_h      numeric := 16;
  v_trend_days_good  numeric := 30;
  v_trend_days_bad   numeric := 3;
  v_stab_ratio_ok    numeric := 1.5;
  v_stab_ratio_bad   numeric := 5;
begin
  select * into v_machine from public.machines where id = p_machine_id;
  if not found then return; end if;

  select * into v_cfg from public.score_config where machine_id = p_machine_id;
  if found then
    v_k_exp           := coalesce(v_cfg.k_exp,              v_k_exp);
    v_z_full          := coalesce(v_cfg.z_full,             v_z_full);
    v_z_zero          := coalesce(v_cfg.z_zero,             v_z_zero);
    v_w_level         := coalesce(v_cfg.w_level,            v_w_level);
    v_w_trend         := coalesce(v_cfg.w_trend,            v_w_trend);
    v_w_stab          := coalesce(v_cfg.w_stab,             v_w_stab);
    v_usage_penalty   := coalesce(v_cfg.usage_penalty,      v_usage_penalty);
    v_expected_daily_h:= coalesce(v_cfg.expected_daily_hours, v_expected_daily_h);
    v_max_daily_h     := coalesce(v_cfg.max_daily_hours,    v_max_daily_h);
    v_trend_days_good := coalesce(v_cfg.trend_days_good,    v_trend_days_good);
    v_trend_days_bad  := coalesce(v_cfg.trend_days_bad,     v_trend_days_bad);
    v_stab_ratio_ok   := coalesce(v_cfg.stab_ratio_ok,      v_stab_ratio_ok);
    v_stab_ratio_bad  := coalesce(v_cfg.stab_ratio_bad,     v_stab_ratio_bad);
  end if;

  v_b       := least(
    coalesce(v_machine.baseline_mean, 0.5 * v_machine.warn_limit),
    0.8 * v_machine.warn_limit
  );
  v_sd      := greatest(coalesce(v_machine.baseline_std, 0.05), 0.01);
  v_w       := v_machine.warn_limit;
  v_a       := v_machine.alarm_limit;
  v_cv_base := v_sd / nullif(v_b, 0);

  case p_range
    when '1d'  then v_lookback := interval '1 day';   v_bin_s := coalesce(p_bin_seconds, 600);
    when '7d'  then v_lookback := interval '7 days';  v_bin_s := coalesce(p_bin_seconds, 3600);
    when '30d' then v_lookback := interval '30 days'; v_bin_s := coalesce(p_bin_seconds, 7200);
    else raise exception 'Unsupported p_range: %. Expected 1d, 7d, or 30d.', p_range;
  end case;
  v_bin_s := greatest(v_bin_s, 10);

  -- Set-based computation (no per-row loops)
  return query
  with
  -- All samples in range + 7 extra days for trend/runtime lookback
  raw_samples as (
    select
      r.ts,
      r.vib_rms,
      date_bin(
        make_interval(secs => v_bin_s),
        r.ts,
        timestamptz '2000-01-01T00:00:00Z'
      ) as bkt,
      (r.ts at time zone v_machine.timezone)::date as local_day
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_now - v_lookback - interval '7 days')
      and r.ts <= v_now
  ),
  -- Daily medians (running only) for slope computation
  daily_medians as (
    select
      local_day as d,
      percentile_cont(0.5) within group (order by vib_rms) as med_vib
    from raw_samples
    where vib_rms >= v_machine.run_threshold
    group by local_day
  ),
  -- Daily running hours for runtime-adjusted
  windowed_steps as (
    select
      ts, local_day, vib_rms,
      lead(ts) over (order by ts) as next_ts
    from raw_samples
  ),
  daily_hours as (
    select
      local_day as d,
      sum(least(extract(epoch from (next_ts - ts)), 30.0)) / 3600.0 as run_h
    from windowed_steps
    where next_ts is not null
      and vib_rms >= v_machine.run_threshold
    group by local_day
  ),
  -- Bucket-level aggregates (restricted to requested range)
  bucket_agg as (
    select
      bkt,
      bkt::date as bkt_date,
      -- Median running vibration (null if no running samples)
      percentile_cont(0.5) within group (order by vib_rms)
        filter (where vib_rms >= v_machine.run_threshold) as v_med,
      count(*) filter (where vib_rms >= v_machine.run_threshold) as n_run,
      -- CV within bucket (need >= 30 running samples)
      case when count(*) filter (where vib_rms >= v_machine.run_threshold) >= 30
        then stddev_pop(vib_rms) filter (where vib_rms >= v_machine.run_threshold)
             / nullif(avg(vib_rms) filter (where vib_rms >= v_machine.run_threshold), 0)
        else null
      end as cv_now
    from raw_samples
    where ts >= (v_now - v_lookback)   -- only yield buckets in the requested range
    group by bkt
  ),
  -- Per-bucket regression slope from daily medians in preceding 7 days
  bucket_slope as (
    select
      ba.bkt,
      (
        select
          case when count(*) >= 3
            then regr_slope(sub.med_vib, sub.day_x)
            else null
          end
        from (
          select dm.med_vib, (dm.d - min(dm.d) over ())::numeric as day_x
          from daily_medians dm
          where dm.d between ba.bkt_date - 7 and ba.bkt_date
        ) sub
      ) as slope_per_day
    from bucket_agg ba
  ),
  -- Per-bucket avg daily hours from daily_hours in preceding 7 days
  bucket_runtime as (
    select
      ba.bkt,
      (
        select
          case when count(*) filter (where dh.run_h > 1) > 0
            then avg(dh.run_h) filter (where dh.run_h > 1)
            else null
          end
        from daily_hours dh
        where dh.d between ba.bkt_date - 7 and ba.bkt_date
      ) as avg_daily_h
    from bucket_agg ba
  ),
  -- Combine all per-bucket data
  combined as (
    select
      ba.bkt,
      ba.v_med        as v,
      ba.cv_now,
      bs.slope_per_day,
      br.avg_daily_h,
      -- anchored_zone (also needed for weighted & runtime_adjusted)
      case
        when ba.v_med is null        then null
        when ba.v_med <= v_b         then 100.0
        when ba.v_med <  v_w         then 100.0 - 40.0 * (ba.v_med - v_b) / (v_w - v_b)
        when ba.v_med <  v_a         then 60.0  - 40.0 * (ba.v_med - v_w) / (v_a - v_w)
        when ba.v_med <  1.5 * v_a   then 20.0  - 20.0 * (ba.v_med - v_a) / (0.5 * v_a)
        else 0.0
      end as anchored_zone,
      -- shared clamped ratio for original / exponential
      case
        when ba.v_med is not null and v_a > v_b
          then least(1.0, greatest(0.0, (ba.v_med - v_b) / (v_a - v_b)))
        else null
      end as ratio
    from bucket_agg ba
    join bucket_slope   bs on bs.bkt = ba.bkt
    join bucket_runtime br on br.bkt = ba.bkt
  ),
  -- Compute all 6 numeric scores per bucket
  scored as (
    select
      bkt,
      v,
      anchored_zone,
      avg_daily_h,
      slope_per_day,
      -- 1. original_linear
      case when v is null then null
        else round(100.0 * (1.0 - coalesce(ratio, 0.0)))
      end as s_original,
      -- 2. anchored_zone
      case when v is null then null
        else round(least(100.0, greatest(0.0, coalesce(anchored_zone, 0.0))))
      end as s_anchored,
      -- 3. exponential
      case when v is null then null
        else round(least(100.0, greatest(0.0,
          100.0 * exp(-v_k_exp * greatest(0.0, coalesce(ratio, 0.0)))
        )))
      end as s_exponential,
      -- 4. zscore
      case
        when v is null then null
        when (v - v_b) / nullif(v_sd, 0) <= v_z_full  then 100.0
        when (v - v_b) / nullif(v_sd, 0) >= v_z_zero  then 0.0
        else round(100.0 * (1.0 -
          ((v - v_b) / nullif(v_sd, 0) - v_z_full) / (v_z_zero - v_z_full)
        ))
      end as s_zscore,
      -- trend_score (for weighted)
      case
        when v is null           then null
        when v >= v_w            then 0.0
        when slope_per_day is null or slope_per_day <= 0 then 100.0
        when (v_w - v) / slope_per_day >= v_trend_days_good then 100.0
        when (v_w - v) / slope_per_day <= v_trend_days_bad  then 0.0
        else round(100.0 * ((v_w - v) / slope_per_day - v_trend_days_bad)
                         / (v_trend_days_good - v_trend_days_bad))
      end as trend_score,
      -- stability_score (for weighted)
      case
        when v is null or cv_now is null
          or v_cv_base is null or v_cv_base <= 0  then null
        when cv_now / v_cv_base <= v_stab_ratio_ok  then 100.0
        when cv_now / v_cv_base >= v_stab_ratio_bad then 0.0
        else round(100.0 * (1.0 -
          (cv_now / v_cv_base - v_stab_ratio_ok)
          / (v_stab_ratio_bad - v_stab_ratio_ok)
        ))
      end as stab_score
    from combined
  ),
  -- Compute weighted and runtime_adjusted (need anchored from scored)
  final_scores as (
    select
      bkt,
      s_original,
      s_anchored,
      s_exponential,
      s_zscore,
      -- 5. weighted (renormalized when stab missing)
      case when v is null then null
        else round(
          (  v_w_level * coalesce(s_anchored, 0.0)
           + v_w_trend * coalesce(trend_score, 0.0)
           + case when stab_score is not null then v_w_stab * stab_score else 0.0 end
          ) / nullif(
            v_w_level + v_w_trend
            + case when stab_score is not null then v_w_stab else 0.0 end
          , 0.0)
        )
      end as s_weighted,
      -- 6. runtime_adjusted
      case
        when v is null or anchored_zone is null then null
        when avg_daily_h is null
          then round(least(100.0, greatest(0.0, coalesce(anchored_zone, 0.0))))
        else round(least(100.0, greatest(0.0,
          anchored_zone * (1.0 - v_usage_penalty *
            least(1.0, greatest(0.0,
              (avg_daily_h - v_expected_daily_h)
              / nullif(v_max_daily_h - v_expected_daily_h, 0.0)
            ))
          )
        )))
      end as s_runtime
    from scored
  )
  -- Unpivot to long format (bucket, method, score)
  select fs.bkt, 'original_linear'::text, fs.s_original  from final_scores fs
  union all
  select fs.bkt, 'anchored_zone',         fs.s_anchored   from final_scores fs
  union all
  select fs.bkt, 'exponential',           fs.s_exponential from final_scores fs
  union all
  select fs.bkt, 'zscore',               fs.s_zscore      from final_scores fs
  union all
  select fs.bkt, 'weighted',             fs.s_weighted    from final_scores fs
  union all
  select fs.bkt, 'runtime_adjusted',     fs.s_runtime     from final_scores fs
  union all
  select sc.bkt, 'vibration',            sc.v             from scored sc
  order by 1, 2;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Function grants (authenticated only; anon gets nothing)
-- ---------------------------------------------------------------------------
revoke all on function public.get_score_inputs(text, timestamptz) from public, anon;
revoke all on function public.get_scores(text, timestamptz)        from public, anon;
revoke all on function public.get_score_series(text, text, int)    from public, anon;

grant execute on function public.get_score_inputs(text, timestamptz) to authenticated;
grant execute on function public.get_scores(text, timestamptz)        to authenticated;
grant execute on function public.get_score_series(text, text, int)    to authenticated;
