export type MachineRunState = 'running' | 'stopped' | 'offline';
export type VibrationZone = 'normal' | 'warning' | 'alarm';
export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertStreamStatus = 'connected' | 'reconnecting' | 'failed';
export type TimeRange = '1h' | '1d' | '7d';
export type MockScenario =
  | 'normal'
  | 'warning'
  | 'alarm'
  | 'stopped'
  | 'offline'
  | 'empty'
  | 'error'
  | 'demo-alerts'
  | 'all-null-tags';

export interface Machine {
  id: string;
  name: string;
  type: string | null;
  rated_power_kw: number | null;
  warn_limit: number;
  alarm_limit: number;
  run_threshold: number;
  baseline_mean: number | null;
  baseline_std: number | null;
  timezone: string;
}

export interface LatestReading {
  ts: string;
  vib_rms: number;
}

export interface MachineStatus {
  machine: Machine;
  latest: LatestReading | null;
  data_age_seconds: number | null;
  status: MachineRunState;
  status_since: string | null;
  running_for_seconds: number | null;
  zone: VibrationZone;
  representative_value: number | null;
  is_last_known: boolean;
  health_score: number | null;
  pct_vs_baseline: number | null;
  trend_per_day: number | null;
  tag?: {
    value: number;
    ts: string;
    is_last_known: boolean;
  } | null;
}

export interface RuntimeSummary {
  today_s: number;
  last_24h_s: number;
  last_7d_s: number;
  last_30d_s: number;
  availability_24h_pct: number;
}

export interface DailyRuntime {
  day: string; // YYYY-MM-DD in machine timezone
  run_seconds: number;
}

export interface TimelineInterval {
  state: MachineRunState;
  start_ts: string;
  end_ts: string;
}

export interface TrendPoint {
  bucket: string;
  avg_vib: number;
  max_vib: number;
  tag_mode?: number | null;
}

export interface Reading {
  id: number;
  machine_id: string;
  ts: string;
  vib_rms: number;
  tag?: number | null;
}

export interface TagSummaryRow {
  tag: number;
  samples: number;
  seconds: number;
  pct: number;
}

export interface TagChangeRow {
  ts: string;
  from_tag: number;
  to_tag: number;
}

export interface Alert {
  id: number;
  machine_id: string;
  ts: string;
  severity: AlertSeverity;
  reason: string;
  value: number | null;
  acknowledged: boolean;
}

export type ScoreRange = '1d' | '7d' | '30d';

export interface ScoreConfig {
  machine_id: string;
  k_exp: number;
  z_full: number;
  z_zero: number;
  w_level: number;
  w_trend: number;
  w_stab: number;
  usage_penalty: number;
  expected_daily_hours: number;
  max_daily_hours: number;
  trend_days_good: number;
  trend_days_bad: number;
  stab_ratio_ok: number;
  stab_ratio_bad: number;
  iso_ab: number;
  iso_bc: number;
  iso_cd: number;
}

export interface ScoreInputs {
  v: number | null;
  b: number;
  sd: number;
  w: number;
  a: number;
  slope_per_day: number | null;
  cv_now: number | null;
  cv_base: number;
  avg_daily_h: number | null;
  is_last_known: boolean;
  is_running: boolean;
  config: ScoreConfig;
}

export interface ScoreRow {
  method: string;
  score: number | null;
  zone: string;
  note: string | null;
  formula: string | null;
}

export interface ScoreSeriesPoint {
  bucket: string;
  method: string;
  score: number | null;
}

