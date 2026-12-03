-- ============================================================================
-- cogxar – Analog Physical AI 4-Bit Tag Schema Migration (tag.sql)
-- Run in the Supabase SQL editor AFTER schema.sql (and scores.sql if present).
-- The 4-bit tag (0-15) is sent with readings. Meanings are not yet known.
-- Display-only: never interpret, never raise alerts, never invent meanings.
-- All functions: STABLE, SECURITY INVOKER, explicit GRANT to authenticated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Add tag column to readings table
-- ----------------------------------------------------------------------------
alter table public.readings
  add column if not exists tag smallint check (tag between 0 and 15);

-- Index for efficient tag-filtered lookups and change analysis
create index if not exists idx_readings_machine_tag_ts
  on public.readings (machine_id, ts desc)
  where tag is not null;

-- ----------------------------------------------------------------------------
-- 2. Update get_readings
--    Returns setof public.readings, now including the tag column.
-- ----------------------------------------------------------------------------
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
  select *
  from public.readings r
  where r.machine_id = p_machine_id
    and r.ts >= (v_now - v_lookback)
    and r.ts <= v_now
  order by r.ts desc
  limit v_limit
  offset v_offset;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Update get_machine_status
--    Adds tag: { value, ts, is_last_known } to the returned JSONB object.
--    Looks for non-null tag within last 5 minutes; if none, within 24 hours.
-- ----------------------------------------------------------------------------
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

  -- Tag variables
  v_tag_val         smallint := null;
  v_tag_ts          timestamptz := null;
  v_tag_last_known  boolean := false;
  v_tag_obj         jsonb := null;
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

  -- Retrieve latest non-null tag
  -- 1) Try within the last 5 minutes
  select r.tag, r.ts
  into v_tag_val, v_tag_ts
  from public.readings r
  where r.machine_id = p_machine_id
    and r.tag is not null
    and r.ts >= (v_now - c_rep_window)
    and r.ts <= v_now
  order by r.ts desc
  limit 1;

  if v_tag_val is not null then
    v_tag_last_known := false;
  else
    -- 2) Fallback to last known non-null tag within 24 hours
    select r.tag, r.ts
    into v_tag_val, v_tag_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.tag is not null
      and r.ts >= (v_now - c_fallback_window)
      and r.ts <= v_now
    order by r.ts desc
    limit 1;

    if v_tag_val is not null then
      v_tag_last_known := true;
    end if;
  end if;

  if v_tag_val is not null then
    v_tag_obj := jsonb_build_object(
      'value', v_tag_val,
      'ts', v_tag_ts,
      'is_last_known', v_tag_last_known
    );
  end if;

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
      'trend_per_day', null,
      'tag', v_tag_obj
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
    'trend_per_day', v_trend_per_day,
    'tag', v_tag_obj
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. New function get_tag_summary
--    Returns time spent in each tag value (1h / 1d / 7d):
--    tag, samples, seconds, pct.
--    seconds = sum of least(next_ts - ts, 30 s).
--    ordered by tag asc.
-- ----------------------------------------------------------------------------
create or replace function public.get_tag_summary(
  p_machine_id text,
  p_range text
)
returns table(tag smallint, samples bigint, seconds numeric, pct numeric)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  c_max_sample_gap constant numeric := 30.0;
  v_now            timestamptz := now();
  v_lookback       interval;
begin
  case p_range
    when '1h' then v_lookback := interval '1 hour';
    when '1d' then v_lookback := interval '1 day';
    when '7d' then v_lookback := interval '7 days';
    else
      raise exception 'Unsupported p_range: %. Expected 1h, 1d, or 7d.', p_range;
  end case;

  return query
  with windowed as (
    select
      r.tag,
      r.ts,
      lead(r.ts) over (order by r.ts) as next_ts
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_now - v_lookback)
      and r.ts <= v_now
      and r.tag is not null
  ),
  tagged_agg as (
    select
      w.tag as t_val,
      count(*)::bigint as t_samples,
      round(sum(least(greatest(0, extract(epoch from (w.next_ts - w.ts))), c_max_sample_gap))::numeric, 1) as t_seconds
    from windowed w
    where w.next_ts is not null
    group by w.tag
  ),
  totals as (
    select sum(t_seconds) as total_seconds
    from tagged_agg
  )
  select
    ta.t_val as tag,
    ta.t_samples as samples,
    ta.t_seconds as seconds,
    case
      when tot.total_seconds > 0
        then round(((ta.t_seconds / tot.total_seconds) * 100.0)::numeric, 1)
      else 0.0
    end as pct
  from tagged_agg ta
  cross join totals tot
  order by ta.t_val asc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. New function get_tag_changes
--    Returns points in time where tag value changes from previous non-null tag.
-- ----------------------------------------------------------------------------
create or replace function public.get_tag_changes(
  p_machine_id text,
  p_range text,
  p_limit int default 200
)
returns table(ts timestamptz, from_tag smallint, to_tag smallint)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now      timestamptz := now();
  v_lookback interval;
  v_limit    int := least(greatest(coalesce(p_limit, 200), 1), 1000);
begin
  case p_range
    when '1h' then v_lookback := interval '1 hour';
    when '1d' then v_lookback := interval '1 day';
    when '7d' then v_lookback := interval '7 days';
    else
      raise exception 'Unsupported p_range: %. Expected 1h, 1d, or 7d.', p_range;
  end case;

  return query
  with non_null_tags as (
    select
      r.ts,
      r.tag,
      lag(r.tag) over (order by r.ts) as prev_tag
    from public.readings r
    where r.machine_id = p_machine_id
      and r.ts >= (v_now - v_lookback)
      and r.ts <= v_now
      and r.tag is not null
  )
  select
    n.ts,
    n.prev_tag as from_tag,
    n.tag as to_tag
  from non_null_tags n
  where n.prev_tag is not null
    and n.tag <> n.prev_tag
  order by n.ts desc
  limit v_limit;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Extend get_trend with tag_mode smallint
--    Preserves all existing columns (bucket, avg_vib, max_vib) + adds tag_mode.
-- ----------------------------------------------------------------------------
-- Drop old 3-column signature so Postgres allows adding tag_mode column
drop function if exists public.get_trend(text, text, int);

create or replace function public.get_trend(
  p_machine_id text,
  p_range text,
  p_bin_seconds int default null
)
returns table(bucket timestamptz, avg_vib numeric, max_vib numeric, tag_mode smallint)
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
    round(max(r.vib_rms)::numeric, 3) as max_vib,
    mode() within group (order by r.tag) as tag_mode
  from public.readings r
  where r.machine_id = p_machine_id
    and r.ts >= (v_now - v_lookback)
    and r.ts <= v_now
  group by 1
  order by 1 asc;
end;
$$;

-- Also provide get_trend_with_tag alias for complete backwards compatibility
create or replace function public.get_trend_with_tag(
  p_machine_id text,
  p_range text,
  p_bin_seconds int default null
)
returns table(bucket timestamptz, avg_vib numeric, max_vib numeric, tag_mode smallint)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select * from public.get_trend(p_machine_id, p_range, p_bin_seconds);
$$;

-- ----------------------------------------------------------------------------
-- 7. Explicit Function Grants (authenticated only)
-- ----------------------------------------------------------------------------
revoke all on function public.get_readings(text, text, int, int) from anon, public;
revoke all on function public.get_machine_status(text) from anon, public;
revoke all on function public.get_tag_summary(text, text) from anon, public;
revoke all on function public.get_tag_changes(text, text, int) from anon, public;
revoke all on function public.get_trend(text, text, int) from anon, public;
revoke all on function public.get_trend_with_tag(text, text, int) from anon, public;

grant execute on function public.get_readings(text, text, int, int) to authenticated;
grant execute on function public.get_machine_status(text) to authenticated;
grant execute on function public.get_tag_summary(text, text) to authenticated;
grant execute on function public.get_tag_changes(text, text, int) to authenticated;
grant execute on function public.get_trend(text, text, int) to authenticated;
grant execute on function public.get_trend_with_tag(text, text, int) to authenticated;
