-- ============================================================================
-- cogxar – Score Comparison Verification and Benchmarking (scores_checks.sql)
-- Run in the Supabase SQL editor to verify formulas, check consistency,
-- and benchmark 30-day series performance.
-- ============================================================================

-- ============================================================================
-- CHECK 1: Reference Formula Numerical Checks
-- Spec constants: b = 1.383, sd = 0.08, w = 2.8, a = 4.5, k_exp = 1.6, z_full = 1, z_zero = 6
-- Target:
--   v = 2.06 -> original ~78, anchored ~81, exponential ~70-71, zscore = 0 (+/-1)
--   v = 2.60 -> original ~61, anchored ~66, exponential ~54,    zscore = 0 (+/-1)
-- ============================================================================

with test_inputs(v, b, sd, w, a, k_exp, z_full, z_zero) as (
  values
    (2.06::numeric, 1.383::numeric, 0.08::numeric, 2.8::numeric, 4.5::numeric, 1.6::numeric, 1.0::numeric, 6.0::numeric),
    (2.60::numeric, 1.383::numeric, 0.08::numeric, 2.8::numeric, 4.5::numeric, 1.6::numeric, 1.0::numeric, 6.0::numeric)
),
calc as (
  select
    v,
    -- ratio
    least(1.0, greatest(0.0, (v - b) / (a - b))) as ratio,
    -- original_linear
    round(100.0 * (1.0 - least(1.0, greatest(0.0, (v - b) / (a - b))))) as original_linear,
    -- anchored_zone
    round(least(100.0, greatest(0.0,
      case
        when v <= b      then 100.0
        when v < w       then 100.0 - 40.0 * (v - b) / (w - b)
        when v < a       then 60.0  - 40.0 * (v - w) / (a - w)
        when v < 1.5 * a then 20.0  - 20.0 * (v - a) / (0.5 * a)
        else 0.0
      end
    ))) as anchored_zone,
    -- exponential
    round(least(100.0, greatest(0.0, 100.0 * exp(-k_exp * greatest(0.0, (v - b) / (a - b)))))) as exponential,
    -- zscore
    round(least(100.0, greatest(0.0,
      case
        when (v - b) / sd <= z_full then 100.0
        when (v - b) / sd >= z_zero then 0.0
        else 100.0 - 100.0 * (((v - b) / sd) - z_full) / (z_zero - z_full)
      end
    ))) as zscore
  from test_inputs
)
select
  v,
  original_linear,
  case when original_linear between 77 and 79 and v = 2.06 or original_linear between 60 and 62 and v = 2.60
       then 'PASS' else 'FAIL' end as orig_status,
  anchored_zone,
  case when anchored_zone between 80 and 82 and v = 2.06 or anchored_zone between 65 and 67 and v = 2.60
       then 'PASS' else 'FAIL' end as anch_status,
  exponential,
  case when exponential between 69 and 72 and v = 2.06 or exponential between 53 and 55 and v = 2.60
       then 'PASS' else 'FAIL' end as exp_status,
  zscore,
  case when zscore = 0 then 'PASS' else 'FAIL' end as z_status
from calc;


-- ============================================================================
-- CHECK 2: Live RPC Consistency Check (get_scores vs newest get_score_series bucket)
-- Verifies get_scores and get_score_series do not drift apart.
-- Tolerance: +/- 2 points for rounding differences and 5-min median vs bucket median.
-- ============================================================================

with current_scores as (
  select method, score as cur_score
  from public.get_scores('motor-01')
  where score is not null and method != 'iso_zone'
),
series_buckets as (
  select
    bucket,
    method,
    score as series_score,
    dense_rank() over (order by bucket desc) as rnk
  from public.get_score_series('motor-01', '1d')
  where score is not null and method not in ('iso_zone', 'vibration')
),
newest_series as (
  select method, series_score, bucket
  from series_buckets
  where rnk = 1
)
select
  c.method,
  c.cur_score,
  s.series_score,
  abs(c.cur_score - s.series_score) as diff,
  case
    when s.series_score is null then 'NO_SERIES_BUCKET'
    when abs(c.cur_score - s.series_score) <= 2 then 'PASS'
    else 'FAIL_DRIFT (> 2 points)'
  end as consistency_status,
  s.bucket as series_bucket_time
from current_scores c
left join newest_series s on s.method = c.method;


-- ============================================================================
-- CHECK 3: Benchmark 30-Day Series Performance
-- Tests execution time of get_score_series across 30 days.
-- If execution time on ~260,000 rows exceeds 3.0 seconds, notify the team and
-- implement a materialized view (mv_score_series_30d) refreshed via pg_cron.
-- ============================================================================

explain analyze
select bucket, method, score
from public.get_score_series('motor-01', '30d');

-- Timing query in milliseconds
do $$
declare
  t0 timestamptz;
  t1 timestamptz;
  elapsed_ms numeric;
  row_cnt int;
begin
  t0 := clock_timestamp();
  select count(*) into row_cnt
  from public.get_score_series('motor-01', '30d');
  t1 := clock_timestamp();
  elapsed_ms := round(extract(epoch from (t1 - t0)) * 1000, 2);

  raise notice 'get_score_series(''motor-01'', ''30d'') returned % rows in % ms', row_cnt, elapsed_ms;

  if elapsed_ms > 3000 then
    raise warning 'QUERY TIME % ms EXCEEDS 3000 ms THRESHOLD. A materialized view or pre-aggregation is recommended.', elapsed_ms;
  else
    raise notice 'Performance OK (% ms <= 3000 ms).', elapsed_ms;
  end if;
end;
$$;
