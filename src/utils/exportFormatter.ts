import { APP_CONFIG } from '../config/appConfig';
import { labelFor, toBits } from '../config/tagLabels';
import type { Alert, Machine, Reading, TagChangeRow, TimeRange, TrendPoint } from '../data/types';
import { formatFilenameTimestamp, formatLocalDateTime } from './time';

export type ExportResolution = '1m' | 'raw';

export interface FormattedReadingExportRow {
  machine: string;
  timestampLocal: string;
  timestampUtc: string;
  vibration: number;
  state: 'Running' | 'Stopped';
  tagDecimal: number | string;
  tagBits: string;
}

export interface FormattedAlertExportRow {
  machine: string;
  timestampLocal: string;
  timestampUtc: string;
  severity: string;
  reason: string;
  value: number | null;
}

export interface FormattedTagChangeExportRow {
  machine: string;
  timestampLocal: string;
  timestampUtc: string;
  fromTag: number;
  fromBits: string;
  fromLabel: string;
  toTag: number;
  toBits: string;
  toLabel: string;
}

export interface FormattedExportPayload {
  fileName: string;
  readingsHeaders: string[];
  readingsRows: FormattedReadingExportRow[];
  alertsHeaders: string[];
  alertsRows: FormattedAlertExportRow[];
  tagChangesHeaders: string[];
  tagChangesRows: FormattedTagChangeExportRow[];
}

export function formatExportFilename(
  machineId: string,
  range: TimeRange,
  now: Date = new Date(),
): string {
  const safeMachine = machineId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${APP_CONFIG.APP_NAME}_${safeMachine}_${range}_${formatFilenameTimestamp(now)}.xlsx`;
}

function toUtcIso(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString();
}

/**
 * Pure formatter transforming readings (or 1-minute trend buckets), alerts, and tag changes
 * into structured workbook sheets, headers, and rows for ExcelJS.
 */
export function formatExportData(params: {
  machine: Machine;
  range: TimeRange;
  resolution: ExportResolution;
  readings?: Reading[];
  trendPoints?: TrendPoint[];
  alerts: Alert[];
  tagChanges?: TagChangeRow[];
  now?: Date;
}): FormattedExportPayload {
  const {
    machine,
    range,
    resolution,
    readings = [],
    trendPoints = [],
    alerts,
    tagChanges = [],
    now,
  } = params;

  const readingsHeaders = [
    'Machine',
    'Timestamp (local)',
    'Timestamp (UTC ISO-8601)',
    `Vibration (${APP_CONFIG.VIB_UNIT})`,
    'State',
    'Tag (decimal)',
    'Tag (bits)',
  ];

  const readingsRows: FormattedReadingExportRow[] =
    resolution === '1m'
      ? trendPoints.map((pt) => ({
          machine: machine.id,
          timestampLocal: formatLocalDateTime(pt.bucket),
          timestampUtc: toUtcIso(pt.bucket),
          vibration: Number(pt.avg_vib),
          state: Number(pt.avg_vib) >= machine.run_threshold ? 'Running' : 'Stopped',
          tagDecimal: pt.tag_mode !== null && pt.tag_mode !== undefined ? pt.tag_mode : '—',
          tagBits: pt.tag_mode !== null && pt.tag_mode !== undefined ? toBits(pt.tag_mode) : '—',
        }))
      : readings.map((r) => ({
          machine: machine.id,
          timestampLocal: formatLocalDateTime(r.ts),
          timestampUtc: toUtcIso(r.ts),
          vibration: Number(r.vib_rms),
          state: Number(r.vib_rms) >= machine.run_threshold ? 'Running' : 'Stopped',
          tagDecimal: r.tag !== null && r.tag !== undefined ? r.tag : '—',
          tagBits: r.tag !== null && r.tag !== undefined ? toBits(r.tag) : '—',
        }));

  const alertsHeaders = [
    'Machine',
    'Timestamp (local)',
    'Timestamp (UTC ISO-8601)',
    'Severity',
    'Reason',
    `Value (${APP_CONFIG.VIB_UNIT})`,
  ];

  const alertsRows: FormattedAlertExportRow[] = alerts.map((a) => ({
    machine: a.machine_id,
    timestampLocal: formatLocalDateTime(a.ts),
    timestampUtc: toUtcIso(a.ts),
    severity: a.severity,
    reason: a.reason,
    value: a.value !== null && a.value !== undefined ? Number(a.value) : null,
  }));

  const tagChangesHeaders = [
    'Machine',
    'Timestamp (local)',
    'Timestamp (UTC ISO-8601)',
    'From Tag (decimal)',
    'From Tag (bits)',
    'From Label',
    'To Tag (decimal)',
    'To Tag (bits)',
    'To Label',
  ];

  const tagChangesRows: FormattedTagChangeExportRow[] = tagChanges.map((tc) => ({
    machine: machine.id,
    timestampLocal: formatLocalDateTime(tc.ts),
    timestampUtc: toUtcIso(tc.ts),
    fromTag: tc.from_tag,
    fromBits: toBits(tc.from_tag),
    fromLabel: labelFor(tc.from_tag),
    toTag: tc.to_tag,
    toBits: toBits(tc.to_tag),
    toLabel: labelFor(tc.to_tag),
  }));

  return {
    fileName: formatExportFilename(machine.id, range, now),
    readingsHeaders,
    readingsRows,
    alertsHeaders,
    alertsRows,
    tagChangesHeaders,
    tagChangesRows,
  };
}
