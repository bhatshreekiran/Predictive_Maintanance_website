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

export interface RequestOptions {
  signal?: AbortSignal;
}

/**
 * Read-only data access contract for cogxar vibration monitoring.
 * UI components consume this interface rather than calling Supabase directly.
 */
export interface VibrationRepository {
  getMachines(options?: RequestOptions): Promise<Machine[]>;
  getMachineStatus(machineId: string, options?: RequestOptions): Promise<MachineStatus | null>;
  getRuntime(machineId: string, options?: RequestOptions): Promise<RuntimeSummary | null>;
  getRuntimeDaily(
    machineId: string,
    days?: number,
    options?: RequestOptions,
  ): Promise<DailyRuntime[]>;
  getRunTimeline(
    machineId: string,
    hours?: number,
    options?: RequestOptions,
  ): Promise<TimelineInterval[]>;
  getTrend(
    machineId: string,
    range: TimeRange,
    binSeconds?: number | null,
    options?: RequestOptions,
  ): Promise<TrendPoint[]>;
  getReadings(
    machineId: string,
    range: TimeRange,
    limit?: number,
    offset?: number,
    options?: RequestOptions,
  ): Promise<Reading[]>;
  getAlerts(
    machineId: string,
    range?: TimeRange,
    limit?: number,
    options?: RequestOptions,
  ): Promise<Alert[]>;
  getAlertsSince(
    machineId: string,
    sinceIso: string,
    limit?: number,
    options?: RequestOptions,
  ): Promise<Alert[]>;
  subscribeAlerts(
    machineId: string,
    onAlert: (alert: Alert) => void,
    onStatus?: (status: AlertStreamStatus) => void,
  ): () => void;
  getScoreInputs(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreInputs | null>;
  getScores(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreRow[]>;
  getScoreSeries(
    machineId: string,
    range: ScoreRange,
    binSeconds?: number | null,
    options?: RequestOptions,
  ): Promise<ScoreSeriesPoint[]>;
  getScoreConfig(
    machineId: string,
    options?: RequestOptions,
  ): Promise<ScoreConfig | null>;
  getTagSummary(
    machineId: string,
    range: TimeRange,
    options?: RequestOptions,
  ): Promise<TagSummaryRow[]>;
  getTagChanges(
    machineId: string,
    range: TimeRange,
    limit?: number,
    options?: RequestOptions,
  ): Promise<TagChangeRow[]>;
}
