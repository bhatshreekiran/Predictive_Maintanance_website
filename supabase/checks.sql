-- ============================================================================
-- cogxar – Post-Load Sanity Checks
-- Run in the Supabase SQL Editor after uploading machines, readings, and alerts.
-- ============================================================================

-- 1. Row counts across all three tables
select 'machines' as table_name, count(*) as row_count from public.machines
union all
select 'readings' as table_name, count(*) as row_count from public.readings
union all
select 'alerts'   as table_name, count(*) as row_count from public.alerts;

-- 2. Machine metadata
select * from public.get_machines();

-- 3. Latest reading and age in seconds for motor-01
select
  machine_id,
  ts as latest_ts_utc,
  round(extract(epoch from (now() - ts))::numeric, 1) as age_seconds,
  vib_rms
from public.readings
where machine_id = 'motor-01'
order by ts desc
limit 5;

-- 4. Computed machine status payload
select public.get_machine_status('motor-01') as machine_status;

-- 5. Runtime summary and daily breakdown (last 7 days)
select public.get_runtime('motor-01') as runtime_summary;
select * from public.get_runtime_daily('motor-01', 7);

-- 6. 24-hour run/stop/offline timeline
select * from public.get_run_timeline('motor-01', 24);

-- 7. 1-day trend sample (first 10 and count)
select count(*) as trend_buckets_1d from public.get_trend('motor-01', '1d');

-- 8. Latest 5 alerts
select * from public.get_alerts('motor-01', '7d', 5);

-- 9. Notifications trigger & cooldown check (run as service role in SQL Editor)
--    Inserts 4 critical readings > alarm_limit; expects ONE critical alert created
--    and the 4th reading suppressed by the 30-minute cooldown.
insert into public.readings (machine_id, ts, vib_rms) values
  ('motor-01', now() - interval '30 seconds', 5.100),
  ('motor-01', now() - interval '20 seconds', 5.200),
  ('motor-01', now() - interval '10 seconds', 5.300),
  ('motor-01', now(),                         5.400);

-- Confirm get_alerts_since returns the single newly created alert
select * from public.get_alerts_since('motor-01', now() - interval '5 minutes', 20);

-- Cleanup test rows after verifying:
-- delete from public.alerts
-- where machine_id = 'motor-01'
--   and ts >= now() - interval '5 minutes'
--   and value in (5.300, 5.400);
-- delete from public.readings
-- where machine_id = 'motor-01'
--   and ts >= now() - interval '5 minutes'
--   and vib_rms in (5.100, 5.200, 5.300, 5.400);

-- ============================================================================
-- 10. Tag checks (Analog Physical AI 4-bit tag)
-- ============================================================================

-- A. Tag counts per value (0-15 and NULL)
select
  coalesce(tag::text, 'NULL') as tag_value,
  count(*) as reading_count,
  round((count(*)::numeric / sum(count(*)) over () * 100.0), 2) as pct
from public.readings
where machine_id = 'motor-01'
group by tag
order by tag nulls last;

-- B. Latest tag in get_machine_status
select
  public.get_machine_status('motor-01')->'tag' as latest_tag_payload;

-- C. Tag summary (time and percentage per tag over 1d and 7d)
select * from public.get_tag_summary('motor-01', '1d');
select * from public.get_tag_summary('motor-01', '7d');

-- D. Recent tag transitions (from_tag -> to_tag)
select * from public.get_tag_changes('motor-01', '7d', 20);

-- E. Tag mode in trend buckets (sample 10 buckets)
select bucket, avg_vib, max_vib, tag_mode
from public.get_trend('motor-01', '1d')
limit 10;

