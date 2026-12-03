import { APP_CONFIG } from '../config/appConfig';
import { getSupabaseClient } from '../config/supabaseClient';
import type { RequestOptions, VibrationRepository } from './repository';
import type {
  Alert,
  AlertStreamStatus,
  DailyRuntime,
  Machine,
  MachineStatus,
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

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

async function callRpc<T>(
  fnName: string,
  args?: Record<string, unknown>,
  options?: RequestOptions,
): Promise<T> {
  throwIfAborted(options?.signal);
  const supabase = getSupabaseClient();
  let query = supabase.rpc(fnName, args);
  if (options?.signal && typeof query.abortSignal === 'function') {
    query = query.abortSignal(options.signal);
  }
  const { data, error } = await query;
  throwIfAborted(options?.signal);
  if (error) {
    throw new Error(`${fnName}: ${error.message}`);
  }
  return data as T;
}

function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v);
}

function nullableNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeMachine(row: Machine): Machine {
  return {
    ...row,
    rated_power_kw: nullableNum(row.rated_power_kw),
    warn_limit: num(row.warn_limit),
    alarm_limit: num(row.alarm_limit),
    run_threshold: num(row.run_threshold),
    baseline_mean: nullableNum(row.baseline_mean),
    baseline_std: nullableNum(row.baseline_std),
  };
}

/**
 * Production repository backed exclusively by read-only Supabase RPC functions.
 */
export class SupabaseRepository implements VibrationRepository {
  async getMachines(options?: RequestOptions): Promise<Machine[]> {
    const rows = await callRpc<Machine[] | null>('get_machines', undefined, options);
    return (rows ?? []).map(normalizeMachine);
  }

  async getMachineStatus(
    machineId: string,
    options?: RequestOptions,
  ): Promise<MachineStatus | null> {
    const raw = await callRpc<MachineStatus | null>(
      'get_machine_status',
      { p_machine_id: machineId },
      options,
    );
    if (!raw) return null;
    return {
      ...raw,
      machine: normalizeMachine(raw.machine),
      latest: raw.latest
        ? { ts: raw.latest.ts, vib_rms: num(raw.latest.vib_rms) }
        : null,
      data_age_seconds: nullableNum(raw.data_age_seconds),
      running_for_seconds: nullableNum(raw.running_for_seconds),
      representative_value: nullableNum(raw.representative_value),
      health_score: nullableNum(raw.health_score),
      pct_vs_baseline: nullableNum(raw.pct_vs_baseline),
      trend_per_day: nullableNum(raw.trend_per_day),
      tag: raw.tag
        ? {
            value: num(raw.tag.value),
            ts: String(raw.tag.ts),
            is_last_known: Boolean(raw.tag.is_last_known),
          }
        : null,
    };
  }

  async getRuntime(
    machineId: string,
    options?: RequestOptions,
  ): Promise<RuntimeSummary | null> {
    const raw = await callRpc<RuntimeSummary | null>(
      'get_runtime',
      { p_machine_id: machineId },
      options,
    );
    if (!raw) return null;
    return {
      today_s: num(raw.today_s),
      last_24h_s: num(raw.last_24h_s),
      last_7d_s: num(raw.last_7d_s),
      last_30d_s: num(raw.last_30d_s),
      availability_24h_pct: num(raw.availability_24h_pct),
    };
  }

  async getRuntimeDaily(
    machineId: string,
    days = 7,
    options?: RequestOptions,
  ): Promise<DailyRuntime[]> {
    const rows = await callRpc<DailyRuntime[] | null>(
      'get_runtime_daily',
      { p_machine_id: machineId, p_days: days },
      options,
    );
    return (rows ?? []).map((r) => ({
      day: r.day,
      run_seconds: num(r.run_seconds),
    }));
  }

  async getRunTimeline(
    machineId: string,
    hours = 24,
    options?: RequestOptions,
  ): Promise<TimelineInterval[]> {
    const rows = await callRpc<TimelineInterval[] | null>(
      'get_run_timeline',
      { p_machine_id: machineId, p_hours: hours },
      options,
    );
    return rows ?? [];
  }

  async getTrend(
    machineId: string,
    range: TimeRange,
    binSeconds: number | null = null,
    options?: RequestOptions,
  ): Promise<TrendPoint[]> {
    const rows = await callRpc<TrendPoint[] | null>(
      'get_trend',
      {
        p_machine_id: machineId,
        p_range: range,
        p_bin_seconds: binSeconds,
      },
      options,
    );
    return (rows ?? []).map((r) => ({
      bucket: r.bucket,
      avg_vib: num(r.avg_vib),
      max_vib: num(r.max_vib),
      tag_mode: r.tag_mode !== null && r.tag_mode !== undefined ? num(r.tag_mode) : null,
    }));
  }

  async getReadings(
    machineId: string,
    range: TimeRange,
    limit = 1000,
    offset = 0,
    options?: RequestOptions,
  ): Promise<Reading[]> {
    const rows = await callRpc<Reading[] | null>(
      'get_readings',
      {
        p_machine_id: machineId,
        p_range: range,
        p_limit: limit,
        p_offset: offset,
      },
      options,
    );
    return (rows ?? []).map((r) => ({
      ...r,
      vib_rms: num(r.vib_rms),
      tag: r.tag !== null && r.tag !== undefined ? num(r.tag) : null,
    }));
  }

  async getAlerts(
    machineId: string,
    range: TimeRange = '7d',
    limit = 50,
    options?: RequestOptions,
  ): Promise<Alert[]> {
    const rows = await callRpc<Alert[] | null>(
      'get_alerts',
      {
        p_machine_id: machineId,
        p_range: range,
        p_limit: limit,
      },
      options,
    );
    return (rows ?? []).map((a) => ({
      ...a,
      value: nullableNum(a.value),
    }));
  }

  async getAlertsSince(
    machineId: string,
    sinceIso: string,
    limit = 100,
    options?: RequestOptions,
  ): Promise<Alert[]> {
    const rows = await callRpc<Alert[] | null>(
      'get_alerts_since',
      {
        p_machine_id: machineId,
        p_since: sinceIso,
        p_limit: limit,
      },
      options,
    );
    return (rows ?? []).map((a) => ({
      ...a,
      value: nullableNum(a.value),
    }));
  }

  subscribeAlerts(
    machineId: string,
    onAlert: (alert: Alert) => void,
    onStatus?: (status: AlertStreamStatus) => void,
  ): () => void {
    const supabase = getSupabaseClient();
    const seenIds = new Set<number>();
    let latestTs = new Date().toISOString();
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let disposed = false;

    const emitAlert = (raw: Alert) => {
      if (disposed || seenIds.has(raw.id)) return;
      seenIds.add(raw.id);
      if (raw.ts > latestTs) {
        latestTs = raw.ts;
      }
      onAlert({
        ...raw,
        value: nullableNum(raw.value),
      });
    };

    const runPoll = async () => {
      if (disposed) return;
      try {
        const rows = await this.getAlertsSince(machineId, latestTs, 100);
        if (disposed) return;
        // Deliver oldest-to-newest so stream listeners process chronologically
        for (const alert of [...rows].reverse()) {
          emitAlert(alert);
        }
      } catch {
        // Keep polling quietly while Realtime is down
      }
    };

    const startPolling = () => {
      if (disposed || pollTimer !== null) return;
      void runPoll();
      pollTimer = setInterval(() => {
        void runPoll();
      }, APP_CONFIG.POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    onStatus?.('reconnecting');

    const channel = supabase
      .channel(`alerts:${machineId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'alerts',
          filter: `machine_id=eq.${machineId}`,
        },
        (payload) => {
          const row = payload.new as Alert | undefined;
          if (row && typeof row.id === 'number') {
            emitAlert(row);
          }
        },
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          stopPolling();
          onStatus?.('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onStatus?.('failed');
          startPolling();
        } else if (status === 'CLOSED') {
          onStatus?.('reconnecting');
          startPolling();
        }
      });

    return () => {
      disposed = true;
      stopPolling();
      void supabase.removeChannel(channel);
    };
  }

  async getScoreInputs(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreInputs | null> {
    const raw = await callRpc<any>(
      'get_score_inputs',
      { p_machine_id: machineId },
      options,
    );
    if (!raw) return null;
    return {
      v: nullableNum(raw.v),
      b: num(raw.b),
      sd: num(raw.sd),
      w: num(raw.w),
      a: num(raw.a),
      slope_per_day: nullableNum(raw.slope_per_day),
      cv_now: nullableNum(raw.cv_now),
      cv_base: num(raw.cv_base),
      avg_daily_h: nullableNum(raw.avg_daily_h),
      is_last_known: Boolean(raw.is_last_known),
      is_running: Boolean(raw.is_running),
      config: raw.config as ScoreConfig,
    };
  }

  async getScores(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreRow[]> {
    const rows = await callRpc<any[]>(
      'get_scores',
      { p_machine_id: machineId },
      options,
    );
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      method: String(r.method),
      score: nullableNum(r.score),
      zone: String(r.zone),
      note: r.note ? String(r.note) : null,
      formula: r.formula ? String(r.formula) : null,
    }));
  }

  async getScoreSeries(
    machineId: string,
    range: ScoreRange,
    binSeconds?: number | null,
    options?: RequestOptions,
  ): Promise<ScoreSeriesPoint[]> {
    const rows = await callRpc<any[]>(
      'get_score_series',
      {
        p_machine_id: machineId,
        p_range: range,
        p_bin_seconds: binSeconds ?? null,
      },
      options,
    );
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      bucket: String(r.bucket),
      method: String(r.method),
      score: nullableNum(r.score),
    }));
  }

  async getScoreConfig(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreConfig | null> {
    throwIfAborted(options?.signal);
    const supabase = getSupabaseClient();
    let query = supabase
      .from('score_config')
      .select('*')
      .eq('machine_id', machineId)
      .maybeSingle();

    if (options?.signal && typeof (query as any).abortSignal === 'function') {
      query = (query as any).abortSignal(options.signal);
    }
    const { data, error } = await query;
    throwIfAborted(options?.signal);
    if (error) {
      throw new Error(`getScoreConfig: ${error.message}`);
    }
    if (!data) return null;
    return {
      machine_id: String(data.machine_id),
      k_exp: num(data.k_exp),
      z_full: num(data.z_full),
      z_zero: num(data.z_zero),
      w_level: num(data.w_level),
      w_trend: num(data.w_trend),
      w_stab: num(data.w_stab),
      usage_penalty: num(data.usage_penalty),
      expected_daily_hours: num(data.expected_daily_hours),
      max_daily_hours: num(data.max_daily_hours),
      trend_days_good: num(data.trend_days_good),
      trend_days_bad: num(data.trend_days_bad),
      stab_ratio_ok: num(data.stab_ratio_ok),
      stab_ratio_bad: num(data.stab_ratio_bad),
      iso_ab: num(data.iso_ab),
      iso_bc: num(data.iso_bc),
      iso_cd: num(data.iso_cd),
    };
  }

  async getTagSummary(
    machineId: string,
    range: TimeRange,
    options?: RequestOptions,
  ): Promise<TagSummaryRow[]> {
    const rows = await callRpc<any[] | null>(
      'get_tag_summary',
      { p_machine_id: machineId, p_range: range },
      options,
    );
    return (rows ?? []).map((r) => ({
      tag: num(r.tag),
      samples: num(r.samples),
      seconds: num(r.seconds),
      pct: num(r.pct),
    }));
  }

  async getTagChanges(
    machineId: string,
    range: TimeRange,
    limit = 200,
    options?: RequestOptions,
  ): Promise<TagChangeRow[]> {
    const rows = await callRpc<any[] | null>(
      'get_tag_changes',
      {
        p_machine_id: machineId,
        p_range: range,
        p_limit: limit,
      },
      options,
    );
    return (rows ?? []).map((r) => ({
      ts: String(r.ts),
      from_tag: num(r.from_tag),
      to_tag: num(r.to_tag),
    }));
  }
}
