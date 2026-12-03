-- ============================================================================
-- cogxar – Vibration Monitoring Schema (Postgres 15+ / Supabase)
-- Monitoring-only frontend access: strict read-only RLS + explicit GRANTs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------
create table if not exists public.machines (
  id text primary key,
  name text not null,
  type text,
  rated_power_kw numeric,
  warn_limit numeric not null,
  alarm_limit numeric not null,
  run_threshold numeric not null default 0.5,
  baseline_mean numeric,
  baseline_std numeric,
  timezone text not null default 'Asia/Kolkata'
);

create table if not exists public.readings (
  id bigint generated always as identity primary key,
  machine_id text not null references public.machines(id),
  ts timestamptz not null default now(),
  vib_rms numeric(8,3) not null
);

create index if not exists idx_readings_machine_ts
  on public.readings (machine_id, ts desc);

create table if not exists public.alerts (
  id bigint generated always as identity primary key,
  machine_id text not null references public.machines(id),
  ts timestamptz not null default now(),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  reason text not null,
  value numeric,
  acknowledged boolean not null default false
);

create index if not exists idx_alerts_machine_ts
  on public.alerts (machine_id, ts desc);

-- ----------------------------------------------------------------------------
-- 2. Row Level Security & Explicit Grants (Read-Only for authenticated)
-- ----------------------------------------------------------------------------
alter table public.machines enable row level security;
alter table public.readings enable row level security;
alter table public.alerts enable row level security;

drop policy if exists machines_select_authenticated on public.machines;
create policy machines_select_authenticated
  on public.machines
  for select
  to authenticated
  using (true);

drop policy if exists readings_select_authenticated on public.readings;
create policy readings_select_authenticated
  on public.readings
  for select
  to authenticated
  using (true);

drop policy if exists alerts_select_authenticated on public.alerts;
create policy alerts_select_authenticated
  on public.alerts
  for select
  to authenticated
  using (true);

-- Explicit schema & table grants ("automatically expose new tables" is OFF)
revoke all on public.machines, public.readings, public.alerts from anon, public;
grant usage on schema public to authenticated;
grant select on public.machines, public.readings, public.alerts to authenticated;

-- ----------------------------------------------------------------------------
-- 3. RPC Functions (STABLE, SECURITY INVOKER)
--    Shared domain constants documented in each function:
--      * OFFLINE_TIMEOUT = 60 seconds (no sample within 60 s => 'offline')
--      * MAX_SAMPLE_GAP  = 30 seconds (cap on sample-to-sample runtime integration)
--      * REP_WINDOW      = 5 minutes  (median window for representative_value)
-- ----------------------------------------------------------------------------

-- 1) get_machines() -> setof machines
create or replace function public.get_machines()
returns setof public.machines
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select *
  from public.machines
  order by id;
$$;

-- 2) get_machine_status(p_machine_id text) -> jsonb
create or replace function public.get_machine_status(p_machine_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  -- Constants
  c_offline_timeout constant interval := interval '60 seconds'; -- offline if latest sample is older than 60 s
  c_rep_window      constant interval := interval '5 minutes';  -- median window for representative value
  c_fallback_window constant interval := interval '24 hours';   -- lookback for last known running value
  c_trend_days      constant int      := 7;                     -- window for daily median slope

  v_now             timestamptz := now();
  v_machine         public.machines%rowtype;
  v_latest_ts       timestamptz;
  v_latest_vib      numeric;
  v_data_age_s      numeric;
  v_is_running      boolean;
  v_status          text;
  v_status_since    timestamptz;
  v_prev_ts         timestamptz;
  v_running_for_s   numeric := null;
  v_rep_value       numeric := null;
  v_is_last_known   boolean := false;
  v_last_run_ts     timestamptz;
  v_zone            text := 'normal';
  v_health_score    int := null;
  v_pct_vs_base     numeric := null;
  v_trend_per_day   numeric := null;
  v_day_count       int := 0;
  rec               record;
begin
  select * into v_machine
  from public.machines
  where id = p_machine_id;

  if not found then
    return null;
  end if;

  select r.ts, r.vib_rms
  into v_latest_ts, v_latest_vib
  from public.readings r
  where r.machine_id = p_machine_id
  order by r.ts desc
  limit 1;

  if v_latest_ts is null then
    return jsonb_build_object(
      'machine', jsonb_build_object(
        'id', v_machine.id,
        'name', v_machine.name,
        'type', v_machine.type,
        'rated_power_kw', v_machine.rated_power_kw,
        'warn_limit', v_machine.warn_limit,
        'alarm_limit', v_machine.alarm_limit,
        'run_threshold', v_machine.run_threshold,
        'baseline_mean', v_machine.baseline_mean,
        'baseline_std', v_machine.baseline_std,
        'timezone', v_machine.timezone
      ),
      'latest', null,
      'data_age_seconds', null,
      'status', 'offline',
      'status_since', null,
      'running_for_seconds', null,
      'zone', 'normal',
      'representative_value', null,
      'is_last_known', true,
      'health_score', null,
      'pct_vs_baseline', null,
      'trend_per_day', null
    );
  end if;

  v_data_age_s := round(greatest(0, extract(epoch from (v_now - v_latest_ts)))::numeric, 1);
  v_is_running := v_latest_vib >= v_machine.run_threshold;

  if (v_now - v_latest_ts) > c_offline_timeout then
    v_status := 'offline';
    v_status_since := v_latest_ts;
  else
    v_status := case when v_is_running then 'running' else 'stopped' end;

    -- Walk backwards using (machine_id, ts desc) index to stop immediately at the first state change or >60 s gap
    v_status_since := v_latest_ts;
    v_prev_ts := v_latest_ts;
    for rec in
      select r.ts, (r.vib_rms >= v_machine.run_threshold) as sample_running
      from public.readings r
      where r.machine_id = p_machine_id
        and r.ts <= v_latest_ts
      order by r.ts desc
    loop
      exit when rec.sample_running <> v_is_running;
      exit when (v_prev_ts - rec.ts) > c_offline_timeout;
      v_status_since := rec.ts;
      v_prev_ts := rec.ts;
    end loop;
  end if;

  if v_status = 'running' then
    v_running_for_s := round(greatest(0, extract(epoch from (v_now - v_status_since)))::numeric, 0);
    v_is_last_known := false;

    select round(percentile_cont(0.5) within group (order by r.vib_rms)::numeric, 3)
    into v_rep_value
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_latest_ts - c_rep_window)
      and r.ts <= v_latest_ts
      and r.vib_rms >= v_machine.run_threshold;
  else
    v_is_last_known := true;

    select max(r.ts)
    into v_last_run_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_now - c_fallback_window)
      and r.vib_rms >= v_machine.run_threshold;

    if v_last_run_ts is not null then
      select round(percentile_cont(0.5) within group (order by r.vib_rms)::numeric, 3)
      into v_rep_value
      from public.readings r
      where r.machine_id = p_machine_id
        and r.ts >= (v_last_run_ts - c_rep_window)
        and r.ts <= v_last_run_ts
        and r.vib_rms >= v_machine.run_threshold;
    end if;
  end if;

  if v_rep_value is not null then
    if v_rep_value >= v_machine.alarm_limit then
      v_zone := 'alarm';
    elsif v_rep_value >= v_machine.warn_limit then
      v_zone := 'warning';
    else
      v_zone := 'normal';
    end if;

    if v_machine.baseline_mean is not null and v_machine.alarm_limit > v_machine.baseline_mean then
      v_health_score := round(
        100.0 * (
          1.0 - least(1.0, greatest(0.0,
            (v_rep_value - v_machine.baseline_mean) / (v_machine.alarm_limit - v_machine.baseline_mean)
          ))
        )
      )::int;
    end if;

    if v_machine.baseline_mean is not null and v_machine.baseline_mean > 0 then
      v_pct_vs_base := round((((v_rep_value - v_machine.baseline_mean) / v_machine.baseline_mean) * 100.0)::numeric, 1);
    end if;
  end if;

  -- Daily medians of running samples over the last 7 days (in machine timezone)
  with daily_medians as (
    select
      (r.ts at time zone v_machine.timezone)::date as local_day,
      percentile_cont(0.5) within group (order by r.vib_rms) as med_vib
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_now - make_interval(days => c_trend_days))
      and r.vib_rms >= v_machine.run_threshold
    group by 1
  ),
  indexed as (
    select
      local_day,
      med_vib,
      (local_day - min(local_day) over ())::numeric as day_x
    from daily_medians
  )
  select
    count(*)::int,
    case when count(*) >= 3 then round(regr_slope(med_vib, day_x)::numeric, 4) else null end
  into v_day_count, v_trend_per_day
  from indexed;

  return jsonb_build_object(
    'machine', jsonb_build_object(
      'id', v_machine.id,
      'name', v_machine.name,
      'type', v_machine.type,
      'rated_power_kw', v_machine.rated_power_kw,
      'warn_limit', v_machine.warn_limit,
      'alarm_limit', v_machine.alarm_limit,
      'run_threshold', v_machine.run_threshold,
      'baseline_mean', v_machine.baseline_mean,
      'baseline_std', v_machine.baseline_std,
      'timezone', v_machine.timezone
    ),
    'latest', jsonb_build_object(
      'ts', v_latest_ts,
      'vib_rms', v_latest_vib
    ),
    'data_age_seconds', v_data_age_s,
    'status', v_status,
    'status_since', v_status_since,
    'running_for_seconds', v_running_for_s,
    'zone', v_zone,
    'representative_value', v_rep_value,
    'is_last_known', v_is_last_known,
    'health_score', v_health_score,
    'pct_vs_baseline', v_pct_vs_base,
    'trend_per_day', v_trend_per_day
  );
end;
$$;

-- 3) get_runtime(p_machine_id text) -> jsonb
create or replace function public.get_runtime(p_machine_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  c_max_sample_gap constant numeric := 30.0; -- max sample gap (s) counted as continuous running time
  v_now            timestamptz := now();
  v_tz             text;
  v_run_threshold  numeric;
  v_today_start    timestamptz;
  v_today_s        numeric := 0;
  v_24h_s          numeric := 0;
  v_7d_s           numeric := 0;
  v_30d_s          numeric := 0;
begin
  select m.timezone, m.run_threshold
  into v_tz, v_run_threshold
  from public.machines m
  where m.id = p_machine_id;

  if not found then
    return null;
  end if;

  v_today_start := ((v_now at time zone v_tz)::date)::timestamp at time zone v_tz;

  with windowed as (
    select
      r.ts,
      r.vib_rms,
      lead(r.ts) over (order by r.ts) as next_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= least(v_today_start, v_now - interval '30 days') - interval '1 minute'
      and r.ts <= v_now
  ),
  running_steps as (
    select
      ts,
      least(extract(epoch from (next_ts - ts)), c_max_sample_gap) as step_s
    from windowed
    where next_ts is not null
      and vib_rms >= v_run_threshold
  )
  select
    coalesce(sum(step_s) filter (where ts >= v_today_start), 0),
    coalesce(sum(step_s) filter (where ts >= v_now - interval '24 hours'), 0),
    coalesce(sum(step_s) filter (where ts >= v_now - interval '7 days'), 0),
    coalesce(sum(step_s) filter (where ts >= v_now - interval '30 days'), 0)
  into v_today_s, v_24h_s, v_7d_s, v_30d_s
  from running_steps;

  return jsonb_build_object(
    'today_s', round(v_today_s)::bigint,
    'last_24h_s', round(v_24h_s)::bigint,
    'last_7d_s', round(v_7d_s)::bigint,
    'last_30d_s', round(v_30d_s)::bigint,
    'availability_24h_pct', round((v_24h_s / 86400.0 * 100.0)::numeric, 1)
  );
end;
$$;

-- 4) get_runtime_daily(p_machine_id text, p_days int default 7) -> table(day date, run_seconds int)
create or replace function public.get_runtime_daily(p_machine_id text, p_days int default 7)
returns table(day date, run_seconds int)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  c_max_sample_gap constant numeric := 30.0; -- max sample gap (s) counted as continuous running time
  v_now            timestamptz := now();
  v_tz             text;
  v_run_threshold  numeric;
  v_days           int := greatest(coalesce(p_days, 7), 1);
  v_end_day        date;
  v_start_day      date;
  v_start_ts       timestamptz;
begin
  select m.timezone, m.run_threshold
  into v_tz, v_run_threshold
  from public.machines m
  where m.id = p_machine_id;

  if not found then
    return;
  end if;

  v_end_day := (v_now at time zone v_tz)::date;
  v_start_day := v_end_day - (v_days - 1);
  v_start_ts := v_start_day::timestamp at time zone v_tz;

  return query
  with days as (
    select gs::date as d
    from generate_series(v_start_day, v_end_day, interval '1 day') gs
  ),
  windowed as (
    select
      r.ts,
      r.vib_rms,
      lead(r.ts) over (order by r.ts) as next_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= v_start_ts
      and r.ts <= v_now
  ),
  per_day as (
    select
      (w.ts at time zone v_tz)::date as local_day,
      round(sum(least(extract(epoch from (w.next_ts - w.ts)), c_max_sample_gap)))::int as run_s
    from windowed w
    where w.next_ts is not null
      and w.vib_rms >= v_run_threshold
    group by 1
  )
  select
    days.d as day,
    coalesce(per_day.run_s, 0) as run_seconds
  from days
  left join per_day on per_day.local_day = days.d
  order by days.d asc;
end;
$$;

-- 5) get_run_timeline(p_machine_id text, p_hours int default 24) -> table(state text, start_ts timestamptz, end_ts timestamptz)
create or replace function public.get_run_timeline(p_machine_id text, p_hours int default 24)
returns table(state text, start_ts timestamptz, end_ts timestamptz)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  c_offline_timeout constant interval := interval '60 seconds'; -- gap > 60 s becomes an 'offline' interval
  v_now             timestamptz := now();
  v_start           timestamptz := v_now - make_interval(hours => greatest(coalesce(p_hours, 24), 1));
  v_run_threshold   numeric;
  v_cur_state       text := null;
  v_cur_start       timestamptz := null;
  v_prev_ts         timestamptz := null;
  v_sample_state    text;
  rec               record;
begin
  select m.run_threshold
  into v_run_threshold
  from public.machines m
  where m.id = p_machine_id;

  if not found then
    return;
  end if;

  for rec in
    select r.ts, r.vib_rms
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= v_start
      and r.ts <= v_now
    order by r.ts asc
  loop
    v_sample_state := case when rec.vib_rms >= v_run_threshold then 'running' else 'stopped' end;

    if v_cur_state is null then
      -- Leading offline interval if first sample starts well after window start
      if (rec.ts - v_start) > c_offline_timeout then
        state := 'offline';
        start_ts := v_start;
        end_ts := rec.ts;
        return next;
      end if;
      v_cur_state := v_sample_state;
      v_cur_start := greatest(v_start, rec.ts);
      v_prev_ts := rec.ts;
    else
      if (rec.ts - v_prev_ts) > c_offline_timeout then
        state := v_cur_state;
        start_ts := v_cur_start;
        end_ts := v_prev_ts;
        return next;

        state := 'offline';
        start_ts := v_prev_ts;
        end_ts := rec.ts;
        return next;

        v_cur_state := v_sample_state;
        v_cur_start := rec.ts;
      elsif v_sample_state <> v_cur_state then
        state := v_cur_state;
        start_ts := v_cur_start;
        end_ts := rec.ts;
        return next;

        v_cur_state := v_sample_state;
        v_cur_start := rec.ts;
      end if;
      v_prev_ts := rec.ts;
    end if;
  end loop;

  if v_cur_state is null then
    state := 'offline';
    start_ts := v_start;
    end_ts := v_now;
    return next;
  else
    if (v_now - v_prev_ts) > c_offline_timeout then
      state := v_cur_state;
      start_ts := v_cur_start;
      end_ts := v_prev_ts;
      return next;

      state := 'offline';
      start_ts := v_prev_ts;
      end_ts := v_now;
      return next;
    else
      state := v_cur_state;
      start_ts := v_cur_start;
      end_ts := v_now;
      return next;
    end if;
  end if;
end;
$$;

-- 6) get_trend(p_machine_id text, p_range text, p_bin_seconds int default null)
create or replace function public.get_trend(
  p_machine_id text,
  p_range text,
  p_bin_seconds int default null
)
returns table(bucket timestamptz, avg_vib numeric, max_vib numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now         timestamptz := now();
  v_lookback    interval;
  v_bin_seconds int;
begin
  case p_range
    when '1h' then
      v_lookback := interval '1 hour';
      v_bin_seconds := coalesce(p_bin_seconds, 30);
    when '1d' then
      v_lookback := interval '1 day';
      v_bin_seconds := coalesce(p_bin_seconds, 600);
    when '7d' then
      v_lookback := interval '7 days';
      v_bin_seconds := coalesce(p_bin_seconds, 3600);
    else
      raise exception 'Unsupported p_range: %. Expected 1h, 1d, or 7d.', p_range;
  end case;

  v_bin_seconds := greatest(v_bin_seconds, 10);

  return query
  select
    date_bin(make_interval(secs => v_bin_seconds), r.ts, timestamptz '2000-01-01T00:00:00Z') as bucket,
    round(avg(r.vib_rms)::numeric, 3) as avg_vib,
    round(max(r.vib_rms)::numeric, 3) as max_vib
  from public.readings r
  where r.machine_id = p_machine_id
    and r.ts >= (v_now - v_lookback)
    and r.ts <= v_now
  group by 1
  order by 1 asc;
end;
$$;

-- 7) get_readings(p_machine_id text, p_range text, p_limit int default 1000, p_offset int default 0)
create or replace function public.get_readings(
  p_machine_id text,
  p_range text,
  p_limit int default 1000,
  p_offset int default 0
)
returns setof public.readings
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now      timestamptz := now();
  v_lookback interval;
  v_limit    int := least(greatest(coalesce(p_limit, 1000), 1), 1000);
  v_offset   int := greatest(coalesce(p_offset, 0), 0);
begin
  case p_range
    when '1h' then v_lookback := interval '1 hour';
    when '1d' then v_lookback := interval '1 day';
    when '7d' then v_lookback := interval '7 days';
    else
      raise exception 'Unsupported p_range: %. Expected 1h, 1d, or 7d.', p_range;
  end case;

  return query
  select r.*
  from public.readings r
  where r.machine_id = p_machine_id
    and r.ts >= (v_now - v_lookback)
    and r.ts <= v_now
  order by r.ts desc
  limit v_limit
  offset v_offset;
end;
$$;

-- 8) get_alerts(p_machine_id text, p_range text default '7d', p_limit int default 50)
create or replace function public.get_alerts(
  p_machine_id text,
  p_range text default '7d',
  p_limit int default 50
)
returns setof public.alerts
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now      timestamptz := now();
  v_lookback interval;
  v_limit    int := least(greatest(coalesce(p_limit, 50), 1), 1000);
begin
  case coalesce(p_range, '7d')
    when '1h' then v_lookback := interval '1 hour';
    when '1d' then v_lookback := interval '1 day';
    when '7d' then v_lookback := interval '7 days';
    else
      raise exception 'Unsupported p_range: %. Expected 1h, 1d, or 7d.', p_range;
  end case;

  return query
  select a.*
  from public.alerts a
  where a.machine_id = p_machine_id
    and a.ts >= (v_now - v_lookback)
    and a.ts <= v_now
  order by a.ts desc
  limit v_limit;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Function Execute Grants (authenticated only)
-- ----------------------------------------------------------------------------
revoke all on function public.get_machines() from public, anon;
revoke all on function public.get_machine_status(text) from public, anon;
revoke all on function public.get_runtime(text) from public, anon;
revoke all on function public.get_runtime_daily(text, int) from public, anon;
revoke all on function public.get_run_timeline(text, int) from public, anon;
revoke all on function public.get_trend(text, text, int) from public, anon;
revoke all on function public.get_readings(text, text, int, int) from public, anon;
revoke all on function public.get_alerts(text, text, int) from public, anon;

grant execute on function public.get_machines() to authenticated;
grant execute on function public.get_machine_status(text) to authenticated;
grant execute on function public.get_runtime(text) to authenticated;
grant execute on function public.get_runtime_daily(text, int) to authenticated;
grant execute on function public.get_run_timeline(text, int) to authenticated;
grant execute on function public.get_trend(text, text, int) to authenticated;
grant execute on function public.get_readings(text, text, int, int) to authenticated;
grant execute on function public.get_alerts(text, text, int) to authenticated;
