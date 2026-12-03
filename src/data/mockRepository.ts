import { classifyZone, computeHealthScore } from '../utils/health';
import type { RequestOptions, VibrationRepository } from './repository';
import type {
  Alert,
  AlertStreamStatus,
  DailyRuntime,
  Machine,
  MachineStatus,
  MockScenario,
  Reading,
  RuntimeSummary,
  ScoreConfig,
  ScoreInputs,
  ScoreRange,
  ScoreRow,
  ScoreSeriesPoint,
  TagChangeRow,
  TagSummaryRow,
  TimeRange,
  TimelineInterval,
  TrendPoint,
} from './types';

const DEFAULT_MACHINE: Machine = {
  id: 'motor-01',
  name: 'Motor 01',
  type: 'motor',
  rated_power_kw: 11,
  warn_limit: 2.8,
  alarm_limit: 4.5,
  run_threshold: 0.5,
  baseline_mean: 1.386,
  baseline_std: 0.08,
  timezone: 'Asia/Kolkata',
};

function checkSignal(options?: RequestOptions) {
  if (options?.signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

function deterministicNoise(index: number): number {
  return Math.sin(index * 1.7) * 0.04 + Math.cos(index * 0.53) * 0.03;
}

function rangeSeconds(range: TimeRange): number {
  switch (range) {
    case '1h':
      return 3600;
    case '1d':
      return 86400;
    case '7d':
      return 7 * 86400;
  }
}

function defaultBinSeconds(range: TimeRange): number {
  switch (range) {
    case '1h':
      return 30;
    case '1d':
      return 600;
    case '7d':
      return 3600;
  }
}

export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  machine_id: 'motor-01',
  k_exp: 1.6,
  z_full: 1,
  z_zero: 6,
  w_level: 0.60,
  w_trend: 0.25,
  w_stab: 0.15,
  usage_penalty: 0.15,
  expected_daily_hours: 8,
  max_daily_hours: 16,
  trend_days_good: 30,
  trend_days_bad: 3,
  stab_ratio_ok: 1.5,
  stab_ratio_bad: 5,
  iso_ab: 0.71,
  iso_bc: 1.8,
  iso_cd: 4.5,
};

function scoreRangeSeconds(range: ScoreRange): number {
  switch (range) {
    case '1d':
      return 86400;
    case '7d':
      return 7 * 86400;
    case '30d':
      return 30 * 86400;
  }
}

function defaultScoreBinSeconds(range: ScoreRange): number {
  switch (range) {
    case '1d':
      return 600;
    case '7d':
      return 3600;
    case '30d':
      return 7200;
  }
}

export function calculateScoresFromInputs(
  inputs: ScoreInputs,
  config: ScoreConfig = DEFAULT_SCORE_CONFIG,
): ScoreRow[] {
  const lkNote = inputs.is_last_known ? ' (last known – motor not currently running)' : '';

  if (inputs.v === null) {
    return [
      {
        method: 'original_linear',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: '100 × (1 − clamp((v − b) / (a − b), 0, 1))',
      },
      {
        method: 'anchored_zone',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: 'piecewise: 100→60 (b..w), 60→20 (w..a), 20→0 (a..1.5a)',
      },
      {
        method: 'exponential',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: '100 × exp(−k × max(0, (v − b) / (a − b)))',
      },
      {
        method: 'zscore',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: 'z = (v − b) / sd; 100 if z ≤ z_full; 0 if z ≥ z_zero',
      },
      {
        method: 'weighted',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: 'w_level × anchored + w_trend × trend_score + w_stab × stab_score',
      },
      {
        method: 'runtime_adjusted',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: 'anchored_zone × (1 − usage_penalty × clamp((avg_h − exp_h) / (max_h − exp_h), 0, 1))',
      },
      {
        method: 'iso_zone',
        score: null,
        zone: 'grey',
        note: 'No running samples available',
        formula: 'ISO 10816/20816 zone letter: A < iso_ab < B < iso_bc < C < iso_cd < D',
      },
    ];
  }

  const { v, b, sd, w, a, slope_per_day, cv_now, cv_base, avg_daily_h } = inputs;
  const ratio = a > b ? Math.min(1.0, Math.max(0.0, (v - b) / (a - b))) : 0.0;

  // 1. original_linear
  const orig = Math.round(100.0 * (1.0 - ratio));

  // 2. anchored_zone
  let anchRaw = 0;
  if (v <= b) anchRaw = 100.0;
  else if (v < w) anchRaw = 100.0 - 40.0 * (v - b) / (w - b);
  else if (v < a) anchRaw = 60.0 - 40.0 * (v - w) / (a - w);
  else if (v < 1.5 * a) anchRaw = 20.0 - 20.0 * (v - a) / (0.5 * a);
  else anchRaw = 0.0;
  const anchored = Math.round(Math.min(100.0, Math.max(0.0, anchRaw)));

  // 3. exponential
  const exp = Math.round(
    Math.min(100.0, Math.max(0.0, 100.0 * Math.exp(-config.k_exp * Math.max(0.0, ratio))))
  );

  // 4. zscore
  const z = (v - b) / (sd > 0 ? sd : 0.01);
  let zScoreRaw = 0;
  if (z <= config.z_full) zScoreRaw = 100.0;
  else if (z >= config.z_zero) zScoreRaw = 0.0;
  else zScoreRaw = 100.0 - 100.0 * (z - config.z_full) / (config.z_zero - config.z_full);
  const zscore = Math.round(Math.min(100.0, Math.max(0.0, zScoreRaw)));

  // 5. weighted
  let trendScore: number;
  if (v >= w) trendScore = 0.0;
  else if (slope_per_day === null || slope_per_day <= 0) trendScore = 100.0;
  else {
    const daysToWarn = (w - v) / slope_per_day;
    if (daysToWarn >= config.trend_days_good) trendScore = 100.0;
    else if (daysToWarn <= config.trend_days_bad) trendScore = 0.0;
    else trendScore = 100.0 * (daysToWarn - config.trend_days_bad) / (config.trend_days_good - config.trend_days_bad);
  }

  let stabScore: number | null = null;
  if (cv_now !== null && cv_base > 0) {
    const r = cv_now / cv_base;
    if (r <= config.stab_ratio_ok) stabScore = 100.0;
    else if (r >= config.stab_ratio_bad) stabScore = 0.0;
    else stabScore = 100.0 * (1.0 - (r - config.stab_ratio_ok) / (config.stab_ratio_bad - config.stab_ratio_ok));
  }

  let weightedScore: number;
  let weightedNote: string;
  if (stabScore !== null) {
    const wSum = config.w_level + config.w_trend + config.w_stab;
    weightedScore = Math.round(
      (config.w_level * anchored + config.w_trend * trendScore + config.w_stab * stabScore) / (wSum || 1)
    );
    weightedNote = `weights ${config.w_level}/${config.w_trend}/${config.w_stab}`;
  } else {
    const wSum = config.w_level + config.w_trend;
    weightedScore = Math.round(
      (config.w_level * anchored + config.w_trend * trendScore) / (wSum || 1)
    );
    weightedNote = `weights ${config.w_level}/${config.w_trend} (stability missing, renormalized)`;
  }
  weightedScore = Math.min(100, Math.max(0, weightedScore));

  // 6. runtime_adjusted
  let runtimeAdj: number;
  let runtimeNote: string;
  if (avg_daily_h === null) {
    runtimeAdj = anchored;
    runtimeNote = 'Equal to anchored zone (no runtime history)';
  } else {
    const excess = Math.min(1.0, Math.max(0.0,
      (avg_daily_h - config.expected_daily_hours) / (config.max_daily_hours - config.expected_daily_hours || 1)
    ));
    runtimeAdj = Math.round(Math.min(100.0, Math.max(0.0, anchored * (1.0 - config.usage_penalty * excess))));
    runtimeNote = `avg ${avg_daily_h.toFixed(1)} h/day (expected ${config.expected_daily_hours} h, max ${config.max_daily_hours} h)`;
  }

  // 7. iso_zone
  let isoZone = 'D';
  if (v < config.iso_ab) isoZone = 'A';
  else if (v < config.iso_bc) isoZone = 'B';
  else if (v < config.iso_cd) isoZone = 'C';

  const zoneFor = (s: number) => (s >= 60 ? 'green' : s >= 20 ? 'amber' : 'red');

  return [
    {
      method: 'original_linear',
      score: orig,
      zone: zoneFor(orig),
      note: `Linear interpolation from baseline to alarm limit${lkNote}`,
      formula: '100 × (1 − clamp((v − b) / (a − b), 0, 1))',
    },
    {
      method: 'anchored_zone',
      score: anchored,
      zone: zoneFor(anchored),
      note: `Piecewise linear across vibration zones${lkNote}`,
      formula: 'piecewise: 100→60 (b..w), 60→20 (w..a), 20→0 (a..1.5a)',
    },
    {
      method: 'exponential',
      score: exp,
      zone: zoneFor(exp),
      note: `k = ${config.k_exp}${lkNote}`,
      formula: '100 × exp(−k × max(0, (v − b) / (a − b)))',
    },
    {
      method: 'zscore',
      score: zscore,
      zone: zoneFor(zscore),
      note: `z = ${z.toFixed(2)}${lkNote}`,
      formula: 'z = (v − b) / sd; 100 if z ≤ z_full; 0 if z ≥ z_zero',
    },
    {
      method: 'weighted',
      score: weightedScore,
      zone: zoneFor(weightedScore),
      note: `${weightedNote}${lkNote}`,
      formula: 'w_level × anchored + w_trend × trend_score + w_stab × stab_score',
    },
    {
      method: 'runtime_adjusted',
      score: runtimeAdj,
      zone: zoneFor(runtimeAdj),
      note: `${runtimeNote}${lkNote}`,
      formula: 'anchored_zone × (1 − usage_penalty × clamp((avg_h − exp_h) / (max_h − exp_h), 0, 1))',
    },
    {
      method: 'iso_zone',
      score: null,
      zone: isoZone,
      note: `v = ${v.toFixed(3)} mm/s; boundaries A/B = ${config.iso_ab}, B/C = ${config.iso_bc}, C/D = ${config.iso_cd} (Class I – PLACEHOLDER)${lkNote}`,
      formula: 'ISO 10816/20816 zone letter: A < iso_ab < B < iso_bc < C < iso_cd < D',
    },
  ];
}

function baseVibForScenario(scenario: MockScenario): number {
  switch (scenario) {
    case 'warning':
      return 3.25;
    case 'alarm':
      return 4.95;
    case 'stopped':
      return 0.07;
    case 'offline':
      return 1.52;
    case 'normal':
    default:
      return 1.72; // ~24% above 1.386 baseline so elevated+rising copy is easy to inspect
  }
}

/**
 * Deterministic in-memory repository supporting all test/preview variants:
 * normal, warning, alarm, stopped, offline, empty, and error.
 */
export class MockRepository implements VibrationRepository {
  private scenario: MockScenario;
  private readonly nowProvider: () => number;

  constructor(scenario: MockScenario = 'normal', nowProvider: () => number = () => Date.now()) {
    this.scenario = scenario;
    this.nowProvider = nowProvider;
  }

  getScenario(): MockScenario {
    return this.scenario;
  }

  setScenario(scenario: MockScenario): void {
    this.scenario = scenario;
  }

  private assertNotError() {
    if (this.scenario === 'error') {
      throw new Error('Simulated backend connection error (mock error scenario).');
    }
  }

  async getMachines(options?: RequestOptions): Promise<Machine[]> {
    checkSignal(options);
    this.assertNotError();
    return [{ ...DEFAULT_MACHINE }];
  }

  async getMachineStatus(
    machineId: string,
    options?: RequestOptions,
  ): Promise<MachineStatus | null> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return null;

    const nowMs = this.nowProvider();

    if (this.scenario === 'empty' || this.scenario === 'all-null-tags') {
      const isNullTagOnly = this.scenario === 'all-null-tags';
      return {
        machine: { ...DEFAULT_MACHINE },
        latest: isNullTagOnly ? { ts: new Date(nowMs - 4_000).toISOString(), vib_rms: 1.72 } : null,
        data_age_seconds: isNullTagOnly ? 4 : null,
        status: isNullTagOnly ? 'running' : 'offline',
        status_since: isNullTagOnly ? new Date(nowMs - 3600_000).toISOString() : null,
        running_for_seconds: isNullTagOnly ? 3600 : null,
        zone: 'normal',
        representative_value: isNullTagOnly ? 1.72 : null,
        is_last_known: !isNullTagOnly,
        health_score: isNullTagOnly ? 88 : null,
        pct_vs_baseline: isNullTagOnly ? 24.1 : null,
        trend_per_day: isNullTagOnly ? 0.02 : null,
        tag: null,
      };
    }

    if (this.scenario === 'offline') {
      const lastSeenMs = nowMs - 420_000; // 7 min ago
      const rep = 1.52;
      return {
        machine: { ...DEFAULT_MACHINE },
        latest: { ts: new Date(lastSeenMs).toISOString(), vib_rms: rep },
        data_age_seconds: 420,
        status: 'offline',
        status_since: new Date(lastSeenMs).toISOString(),
        running_for_seconds: null,
        zone: classifyZone(rep, DEFAULT_MACHINE.warn_limit, DEFAULT_MACHINE.alarm_limit),
        representative_value: rep,
        is_last_known: true,
        health_score: computeHealthScore(
          rep,
          DEFAULT_MACHINE.baseline_mean,
          DEFAULT_MACHINE.alarm_limit,
        ),
        pct_vs_baseline: Number(
          (((rep - DEFAULT_MACHINE.baseline_mean!) / DEFAULT_MACHINE.baseline_mean!) * 100).toFixed(
            1,
          ),
        ),
        trend_per_day: 0.02,
        tag: {
          value: 2,
          ts: new Date(lastSeenMs).toISOString(),
          is_last_known: true,
        },
      };
    }

    if (this.scenario === 'stopped') {
      const latestTs = new Date(nowMs - 4_000).toISOString();
      const stoppedSince = new Date(nowMs - 55 * 60_000).toISOString();
      const rep = 1.49;
      return {
        machine: { ...DEFAULT_MACHINE },
        latest: { ts: latestTs, vib_rms: 0.068 },
        data_age_seconds: 4,
        status: 'stopped',
        status_since: stoppedSince,
        running_for_seconds: null,
        zone: classifyZone(rep, DEFAULT_MACHINE.warn_limit, DEFAULT_MACHINE.alarm_limit),
        representative_value: rep,
        is_last_known: true,
        health_score: computeHealthScore(
          rep,
          DEFAULT_MACHINE.baseline_mean,
          DEFAULT_MACHINE.alarm_limit,
        ),
        pct_vs_baseline: Number(
          (((rep - DEFAULT_MACHINE.baseline_mean!) / DEFAULT_MACHINE.baseline_mean!) * 100).toFixed(
            1,
          ),
        ),
        trend_per_day: 0.015,
        tag: {
          value: 2,
          ts: stoppedSince,
          is_last_known: true,
        },
      };
    }

    const rep = baseVibForScenario(this.scenario);
    const latestTs = new Date(nowMs - 4_000).toISOString();
    const runningForS = 5 * 3600 + 12 * 60;
    const statusSince = new Date(nowMs - runningForS * 1000).toISOString();
    const zone = classifyZone(rep, DEFAULT_MACHINE.warn_limit, DEFAULT_MACHINE.alarm_limit);
    const pctVsBaseline = Number(
      (((rep - DEFAULT_MACHINE.baseline_mean!) / DEFAULT_MACHINE.baseline_mean!) * 100).toFixed(1),
    );

    const tagVal =
      this.scenario === 'alarm' ? 14 : this.scenario === 'warning' ? 6 : 10;

    return {
      machine: { ...DEFAULT_MACHINE },
      latest: {
        ts: latestTs,
        vib_rms: Number((rep + 0.03).toFixed(3)),
      },
      data_age_seconds: 4,
      status: 'running',
      status_since: statusSince,
      running_for_seconds: runningForS,
      zone,
      representative_value: rep,
      is_last_known: false,
      health_score: computeHealthScore(
        rep,
        DEFAULT_MACHINE.baseline_mean,
        DEFAULT_MACHINE.alarm_limit,
      ),
      pct_vs_baseline: pctVsBaseline,
      trend_per_day: this.scenario === 'normal' ? 0.028 : 0.14,
      tag: {
        value: tagVal,
        ts: latestTs,
        is_last_known: false,
      },
    };
  }

  async getRuntime(machineId: string, options?: RequestOptions): Promise<RuntimeSummary | null> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return null;
    if (this.scenario === 'empty') {
      return {
        today_s: 0,
        last_24h_s: 0,
        last_7d_s: 0,
        last_30d_s: 0,
        availability_24h_pct: 0,
      };
    }
    const last24h = this.scenario === 'offline' ? 43_200 : 52_560; // 14 h 36 min
    return {
      today_s: 28_920,
      last_24h_s: last24h,
      last_7d_s: 342_000,
      last_30d_s: 1_368_000,
      availability_24h_pct: Number(((last24h / 86400) * 100).toFixed(1)),
    };
  }

  async getRuntimeDaily(
    machineId: string,
    days = 7,
    options?: RequestOptions,
  ): Promise<DailyRuntime[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return [];

    const count = Math.max(1, days);
    const nowMs = this.nowProvider();
    const out: DailyRuntime[] = [];

    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(nowMs - i * 86400_000);
      const dayStr = d.toISOString().slice(0, 10);
      if (this.scenario === 'empty') {
        out.push({ day: dayStr, run_seconds: 0 });
      } else {
        // Sunday-like off day on index 3 to test zero bars
        const runSeconds = i === 3 ? 0 : Math.round((11 + ((i * 3) % 6)) * 3600);
        out.push({ day: dayStr, run_seconds: runSeconds });
      }
    }
    return out;
  }

  async getRunTimeline(
    machineId: string,
    hours = 24,
    options?: RequestOptions,
  ): Promise<TimelineInterval[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return [];

    const nowMs = this.nowProvider();
    const startMs = nowMs - Math.max(1, hours) * 3600_000;

    if (this.scenario === 'empty') {
      return [
        {
          state: 'offline',
          start_ts: new Date(startMs).toISOString(),
          end_ts: new Date(nowMs).toISOString(),
        },
      ];
    }

    const total = nowMs - startMs;
    const t1 = startMs + Math.round(total * 0.25);
    const t2 = startMs + Math.round(total * 0.35);
    const t3 = startMs + Math.round(total * 0.6);
    const t4 = startMs + Math.round(total * 0.64);
    const t5 = startMs + Math.round(total * 0.85);

    const tailState =
      this.scenario === 'offline'
        ? 'offline'
        : this.scenario === 'stopped'
          ? 'stopped'
          : 'running';

    return [
      { state: 'stopped', start_ts: new Date(startMs).toISOString(), end_ts: new Date(t1).toISOString() },
      { state: 'running', start_ts: new Date(t1).toISOString(), end_ts: new Date(t2).toISOString() },
      { state: 'stopped', start_ts: new Date(t2).toISOString(), end_ts: new Date(t3).toISOString() },
      { state: 'offline', start_ts: new Date(t3).toISOString(), end_ts: new Date(t4).toISOString() },
      { state: 'running', start_ts: new Date(t4).toISOString(), end_ts: new Date(t5).toISOString() },
      { state: tailState, start_ts: new Date(t5).toISOString(), end_ts: new Date(nowMs).toISOString() },
    ];
  }

  async getTrend(
    machineId: string,
    range: TimeRange,
    binSeconds: number | null = null,
    options?: RequestOptions,
  ): Promise<TrendPoint[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id || this.scenario === 'empty') return [];

    const nowMs = this.nowProvider();
    const spanS = rangeSeconds(range);
    const binS = Math.max(10, binSeconds ?? defaultBinSeconds(range));
    const count = Math.min(300, Math.floor(spanS / binS));
    const startMs = nowMs - count * binS * 1000;
    const base = baseVibForScenario(this.scenario);

    const points: TrendPoint[] = [];
    for (let i = 0; i <= count; i++) {
      const tsMs = startMs + i * binS * 1000;
      const isOffWindow = i % 48 >= 38 && i % 48 <= 42 && this.scenario === 'normal';
      let avg: number;
      if (this.scenario === 'stopped' && i > count - 6) {
        avg = 0.065;
      } else if (isOffWindow) {
        avg = 0.062;
      } else {
        const drift = (i / Math.max(1, count)) * 0.25;
        const wave = Math.sin(i / 8) * 0.12;
        avg = Math.max(0.05, base - 0.15 + drift + wave + deterministicNoise(i));
      }
      const spike = i % 37 === 15 && !isOffWindow ? 0.65 : 0.14;
      const tagMode =
        this.scenario === 'all-null-tags'
          ? null
          : isOffWindow
            ? null
            : (Math.floor(i / 8) * 3 + 2) % 16;

      points.push({
        bucket: new Date(tsMs).toISOString(),
        avg_vib: Number(avg.toFixed(3)),
        max_vib: Number((avg + spike).toFixed(3)),
        tag_mode: tagMode,
      });
    }
    return points;
  }

  async getReadings(
    machineId: string,
    range: TimeRange,
    limit = 1000,
    offset = 0,
    options?: RequestOptions,
  ): Promise<Reading[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id || this.scenario === 'empty') return [];

    const cappedLimit = Math.min(Math.max(limit, 1), 1000);
    const spanS = rangeSeconds(range);
    const totalAvailable = Math.min(Math.floor(spanS / 10), 12000);
    if (offset >= totalAvailable) return [];

    const nowMs = this.nowProvider();
    const base = baseVibForScenario(this.scenario);
    const endIdx = Math.min(totalAvailable, offset + cappedLimit);
    const out: Reading[] = [];

    for (let idx = offset; idx < endIdx; idx++) {
      const tsMs = nowMs - (idx * 10 + 4) * 1000;
      const isStoppedSlice = this.scenario === 'stopped' ? idx < 300 : idx % 180 > 155;
      const val = isStoppedSlice
        ? Math.max(0.03, 0.06 + deterministicNoise(idx) * 0.2)
        : Math.max(0.55, base + Math.sin(idx / 12) * 0.18 + deterministicNoise(idx));

      let sampleTag: number | null = null;
      if (this.scenario !== 'all-null-tags') {
        sampleTag = idx % 9 === 0 ? null : (idx * 3 + 1) % 16;
      }

      out.push({
        id: totalAvailable - idx,
        machine_id: machineId,
        ts: new Date(tsMs).toISOString(),
        vib_rms: Number(val.toFixed(3)),
        tag: sampleTag,
      });
    }
    return out;
  }

  async getAlerts(
    machineId: string,
    range: TimeRange = '7d',
    limit = 50,
    options?: RequestOptions,
  ): Promise<Alert[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id || this.scenario === 'empty') return [];

    const nowMs = this.nowProvider();
    const spanMs = rangeSeconds(range) * 1000;
    const allAlerts: Alert[] = [
      {
        id: 105,
        machine_id: machineId,
        ts: new Date(nowMs - 18 * 60_000).toISOString(),
        severity: this.scenario === 'alarm' ? 'critical' : 'warning',
        reason:
          this.scenario === 'alarm'
            ? 'Vibration above alarm limit'
            : 'Vibration above warning limit',
        value: this.scenario === 'alarm' ? 4.92 : 2.91,
        acknowledged: false,
      },
      {
        id: 104,
        machine_id: machineId,
        ts: new Date(nowMs - 2 * 3600_000).toISOString(),
        severity: 'warning',
        reason: 'Sudden vibration spike',
        value: 3.14,
        acknowledged: false,
      },
      {
        id: 103,
        machine_id: machineId,
        ts: new Date(nowMs - 8 * 3600_000).toISOString(),
        severity: 'critical',
        reason: 'Vibration above alarm limit',
        value: 4.88,
        acknowledged: true,
      },
      {
        id: 102,
        machine_id: machineId,
        ts: new Date(nowMs - 22 * 3600_000).toISOString(),
        severity: 'warning',
        reason: 'Vibration above warning limit',
        value: 2.86,
        acknowledged: true,
      },
      {
        id: 101,
        machine_id: machineId,
        ts: new Date(nowMs - 52 * 3600_000).toISOString(),
        severity: 'info',
        reason: 'Monitoring session resumed after dropout',
        value: 1.42,
        acknowledged: true,
      },
      {
        id: 100,
        machine_id: machineId,
        ts: new Date(nowMs - 96 * 3600_000).toISOString(),
        severity: 'warning',
        reason: 'Sudden vibration spike',
        value: 3.45,
        acknowledged: true,
      },
    ];

    return allAlerts
      .filter((a) => nowMs - new Date(a.ts).getTime() <= spanMs)
      .slice(0, Math.min(Math.max(limit, 1), 1000));
  }

  async getAlertsSince(
    machineId: string,
    sinceIso: string,
    limit = 100,
    options?: RequestOptions,
  ): Promise<Alert[]> {
    const sinceMs = new Date(sinceIso).getTime();
    const all = await this.getAlerts(machineId, '7d', 1000, options);
    const filtered = Number.isNaN(sinceMs)
      ? all
      : all.filter((a) => new Date(a.ts).getTime() > sinceMs);
    return filtered.slice(0, Math.min(Math.max(limit, 1), 1000));
  }

  subscribeAlerts(
    machineId: string,
    onAlert: (alert: Alert) => void,
    onStatus?: (status: AlertStreamStatus) => void,
  ): () => void {
    if (this.scenario === 'error') {
      onStatus?.('failed');
      return () => {};
    }

    onStatus?.('connected');

    if (this.scenario !== 'demo-alerts' || machineId !== DEFAULT_MACHINE.id) {
      return () => {};
    }

    let nextId = 1000;
    const emit = (severity: 'warning' | 'critical') => {
      const nowIso = new Date(this.nowProvider()).toISOString();
      onAlert({
        id: nextId++,
        machine_id: machineId,
        ts: nowIso,
        severity,
        reason:
          severity === 'critical'
            ? 'Vibration above alarm limit'
            : 'Vibration above warning limit',
        value: severity === 'critical' ? 4.95 : 3.25,
        acknowledged: false,
      });
    };

    const warnTimer = setInterval(() => emit('warning'), 30_000);
    const critTimer = setInterval(() => emit('critical'), 120_000);

    return () => {
      clearInterval(warnTimer);
      clearInterval(critTimer);
    };
  }

  async getScoreConfig(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreConfig | null> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return null;
    return { ...DEFAULT_SCORE_CONFIG };
  }

  async getScoreInputs(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreInputs | null> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id) return null;

    const baseMean = DEFAULT_MACHINE.baseline_mean ?? 1.386;
    const baseStd = DEFAULT_MACHINE.baseline_std ?? 0.08;
    const warn = DEFAULT_MACHINE.warn_limit;
    const alarm = DEFAULT_MACHINE.alarm_limit;
    const b = Math.min(baseMean, 0.8 * warn);
    const sd = Math.max(baseStd, 0.01);
    const cvBase = sd / b;

    if (this.scenario === 'empty') {
      return {
        v: null,
        b,
        sd,
        w: warn,
        a: alarm,
        slope_per_day: null,
        cv_now: null,
        cv_base: cvBase,
        avg_daily_h: null,
        is_last_known: false,
        is_running: false,
        config: { ...DEFAULT_SCORE_CONFIG },
      };
    }

    if (this.scenario === 'stopped') {
      return {
        v: 1.72,
        b,
        sd,
        w: warn,
        a: alarm,
        slope_per_day: 0.015,
        cv_now: 0.045,
        cv_base: cvBase,
        avg_daily_h: 7.5,
        is_last_known: true,
        is_running: false,
        config: { ...DEFAULT_SCORE_CONFIG },
      };
    }

    if (this.scenario === 'offline') {
      return {
        v: 1.52,
        b,
        sd,
        w: warn,
        a: alarm,
        slope_per_day: 0.01,
        cv_now: 0.04,
        cv_base: cvBase,
        avg_daily_h: 6.0,
        is_last_known: true,
        is_running: false,
        config: { ...DEFAULT_SCORE_CONFIG },
      };
    }

    if (this.scenario === 'warning') {
      return {
        v: 3.25,
        b,
        sd,
        w: warn,
        a: alarm,
        slope_per_day: 0.12,
        cv_now: 0.09,
        cv_base: cvBase,
        avg_daily_h: 12.0,
        is_last_known: false,
        is_running: true,
        config: { ...DEFAULT_SCORE_CONFIG },
      };
    }

    if (this.scenario === 'alarm') {
      return {
        v: 4.95,
        b,
        sd,
        w: warn,
        a: alarm,
        slope_per_day: 0.28,
        cv_now: 0.18,
        cv_base: cvBase,
        avg_daily_h: 15.5,
        is_last_known: false,
        is_running: true,
        config: { ...DEFAULT_SCORE_CONFIG },
      };
    }

    // Default / normal / demo-alerts
    return {
      v: 1.72,
      b,
      sd,
      w: warn,
      a: alarm,
      slope_per_day: 0.015,
      cv_now: 0.045,
      cv_base: cvBase,
      avg_daily_h: 8.5,
      is_last_known: false,
      is_running: true,
      config: { ...DEFAULT_SCORE_CONFIG },
    };
  }

  async getScores(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreRow[]> {
    checkSignal(options);
    this.assertNotError();
    const inputs = await this.getScoreInputs(machineId, options);
    if (!inputs) return [];
    return calculateScoresFromInputs(inputs, inputs.config);
  }

  async getScoreSeries(
    machineId: string,
    range: ScoreRange,
    binSeconds?: number | null,
    options?: RequestOptions,
  ): Promise<ScoreSeriesPoint[]> {
    checkSignal(options);
    this.assertNotError();
    if (machineId !== DEFAULT_MACHINE.id || this.scenario === 'empty') return [];

    const nowMs = this.nowProvider();
    const spanS = scoreRangeSeconds(range);
    const binS = Math.max(10, binSeconds ?? defaultScoreBinSeconds(range));
    const count = Math.min(360, Math.floor(spanS / binS));
    const startMs = nowMs - count * binS * 1000;
    const base = baseVibForScenario(this.scenario);

    const baseMean = DEFAULT_MACHINE.baseline_mean ?? 1.386;
    const baseStd = DEFAULT_MACHINE.baseline_std ?? 0.08;
    const warn = DEFAULT_MACHINE.warn_limit;
    const alarm = DEFAULT_MACHINE.alarm_limit;
    const b = Math.min(baseMean, 0.8 * warn);
    const sd = Math.max(baseStd, 0.01);
    const cvBase = sd / b;

    const points: ScoreSeriesPoint[] = [];

    for (let i = 0; i <= count; i++) {
      const tsMs = startMs + i * binS * 1000;
      const tsIso = new Date(tsMs).toISOString();

      const isOffWindow =
        (i % 48 >= 38 && i % 48 <= 42 && this.scenario === 'normal') ||
        (this.scenario === 'stopped' && i > count - 8);

      if (isOffWindow) {
        const vStop = 0.06;
        for (const method of [
          'original_linear',
          'anchored_zone',
          'exponential',
          'zscore',
          'weighted',
          'runtime_adjusted',
        ]) {
          points.push({ bucket: tsIso, method, score: null });
        }
        points.push({ bucket: tsIso, method: 'vibration', score: vStop });
      } else {
        const drift = (i / Math.max(1, count)) * 0.25;
        const wave = Math.sin(i / 8) * 0.12;
        const vib = Math.max(0.05, base - 0.15 + drift + wave + deterministicNoise(i));
        const roundedVib = Number(vib.toFixed(3));

        const dummyInputs: ScoreInputs = {
          v: roundedVib,
          b,
          sd,
          w: warn,
          a: alarm,
          slope_per_day: 0.015,
          cv_now: 0.045,
          cv_base: cvBase,
          avg_daily_h: 8.5,
          is_last_known: false,
          is_running: true,
          config: DEFAULT_SCORE_CONFIG,
        };

        const scores = calculateScoresFromInputs(dummyInputs, DEFAULT_SCORE_CONFIG);
        for (const s of scores) {
          if (s.method !== 'iso_zone') {
            points.push({ bucket: tsIso, method: s.method, score: s.score });
          }
        }
        points.push({ bucket: tsIso, method: 'vibration', score: roundedVib });
      }
    }
    return points;
  }

  async getTagSummary(
    machineId: string,
    range: TimeRange,
    options?: RequestOptions,
  ): Promise<TagSummaryRow[]> {
    checkSignal(options);
    this.assertNotError();
    if (
      machineId !== DEFAULT_MACHINE.id ||
      this.scenario === 'empty' ||
      this.scenario === 'all-null-tags'
    ) {
      return [];
    }

    const spanS = rangeSeconds(range);
    const activeTags = [
      { tag: 2, share: 0.35 },
      { tag: 5, share: 0.15 },
      { tag: 6, share: 0.20 },
      { tag: 10, share: 0.20 },
      { tag: 14, share: 0.10 },
    ];

    return activeTags.map((t) => {
      const sec = Math.round(spanS * t.share * 0.85);
      const samples = Math.round(sec / 10);
      return {
        tag: t.tag,
        samples,
        seconds: sec,
        pct: Number((t.share * 100).toFixed(1)),
      };
    });
  }

  async getTagChanges(
    machineId: string,
    range: TimeRange,
    limit = 200,
    options?: RequestOptions,
  ): Promise<TagChangeRow[]> {
    checkSignal(options);
    this.assertNotError();
    if (
      machineId !== DEFAULT_MACHINE.id ||
      this.scenario === 'empty' ||
      this.scenario === 'all-null-tags'
    ) {
      return [];
    }

    const nowMs = this.nowProvider();
    const spanS = rangeSeconds(range);
    const count = Math.min(limit, Math.max(5, Math.floor(spanS / 1800)));
    const out: TagChangeRow[] = [];

    const transitions = [
      { from: 2, to: 5 },
      { from: 5, to: 10 },
      { from: 10, to: 6 },
      { from: 6, to: 14 },
      { from: 14, to: 2 },
    ];

    for (let i = 0; i < count; i++) {
      const tsMs = nowMs - (i * 2400 + 120) * 1000;
      if (tsMs < nowMs - spanS * 1000) break;
      const trans = transitions[i % transitions.length];
      out.push({
        ts: new Date(tsMs).toISOString(),
        from_tag: trans.from,
        to_tag: trans.to,
      });
    }

    return out;
  }
}

export function createMockRepository(
  scenario: MockScenario = 'normal',
  nowProvider?: () => number,
): MockRepository {
  return new MockRepository(scenario, nowProvider);
}
