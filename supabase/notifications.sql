-- ============================================================================
-- cogxar – Notifications & Realtime Alerts (Postgres 15+ / Supabase)
-- Run in the Supabase SQL Editor after supabase/schema.sql.
-- Monitoring-only frontend: explicit GRANTs ("automatically expose new tables" is OFF).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Enable Supabase Realtime for public.alerts
--    (RLS still applies: authenticated users can SELECT alerts)
-- ----------------------------------------------------------------------------
alter publication supabase_realtime add table public.alerts;

-- ----------------------------------------------------------------------------
-- 2. RPC: get_alerts_since(p_machine_id, p_since, p_limit)
--    Returns alerts newer than p_since for a machine, newest first.
-- ----------------------------------------------------------------------------
create or replace function public.get_alerts_since(
  p_machine_id text,
  p_since timestamptz,
  p_limit int default 100
)
returns setof public.alerts
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 1000);
begin
  return query
  select a.*
  from public.alerts a
  where a.machine_id = p_machine_id
    and a.ts > p_since
  order by a.ts desc
  limit v_limit;
end;
$$;

revoke all on function public.get_alerts_since(text, timestamptz, int) from public, anon;
grant execute on function public.get_alerts_since(text, timestamptz, int) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Alert Creation Trigger (STAND-IN)
--    NOTE: This trigger is a temporary stand-in until the edge/device sends
--    its own anomaly flag directly into public.alerts.
-- ----------------------------------------------------------------------------
create or replace function public.create_alert_on_reading()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Cooldown length before another alert of the same severity can be created
  c_alert_cooldown constant interval := interval '30 minutes';
  c_backfill_grace constant interval := interval '2 minutes';

  v_warn_limit      numeric;
  v_alarm_limit     numeric;
  v_recent_count    int := 0;
  v_last3_alarm     boolean := false;
  v_last6_warn      boolean := false;
  v_severity        text := null;
  v_reason          text := null;
  v_recent_exists   boolean := false;
begin
  -- Skip historical / bulk-loaded readings so backfills do not flood alerts
  if NEW.ts < (now() - c_backfill_grace) then
    return null;
  end if;

  select m.warn_limit, m.alarm_limit
  into v_warn_limit, v_alarm_limit
  from public.machines m
  where m.id = NEW.machine_id;

  if not found then
    return null;
  end if;

  -- Inspect the last 6 readings for this machine (newest first)
  with last_six as (
    select
      r.vib_rms,
      row_number() over (order by r.ts desc, r.id desc) as rn
    from public.readings r
    where r.machine_id = NEW.machine_id
      and r.ts <= NEW.ts
    order by r.ts desc, r.id desc
    limit 6
  )
  select
    count(*)::int,
    (count(*) filter (where rn <= 3) = 3 and bool_and(vib_rms >= v_alarm_limit) filter (where rn <= 3)),
    (count(*) = 6 and bool_and(vib_rms >= v_warn_limit))
  into v_recent_count, v_last3_alarm, v_last6_warn
  from last_six;

  if coalesce(v_last3_alarm, false) then
    v_severity := 'critical';
    v_reason := 'Vibration above alarm limit';
  elsif coalesce(v_last6_warn, false) then
    v_severity := 'warning';
    v_reason := 'Vibration above warning limit';
  else
    return null;
  end if;

  -- Cooldown: suppress duplicate alert of the same severity within 30 minutes
  select exists (
    select 1
    from public.alerts a
    where a.machine_id = NEW.machine_id
      and a.severity = v_severity
      and a.ts >= (now() - c_alert_cooldown)
  )
  into v_recent_exists;

  if v_recent_exists then
    return null;
  end if;

  insert into public.alerts (machine_id, ts, severity, reason, value)
  values (NEW.machine_id, NEW.ts, v_severity, v_reason, NEW.vib_rms);

  return null;
end;
$$;

revoke all on function public.create_alert_on_reading() from public, anon, authenticated;

drop trigger if exists trg_create_alert_on_reading on public.readings;
create trigger trg_create_alert_on_reading
  after insert on public.readings
  for each row
  execute function public.create_alert_on_reading();
