import { COLORS } from '../config/appConfig';
import type { AlertSeverity, MachineRunState, VibrationZone } from '../data/types';

export function getZoneColor(zone: VibrationZone): string {
  switch (zone) {
    case 'alarm':
      return COLORS.red;
    case 'warning':
      return COLORS.amber;
    case 'normal':
    default:
      return COLORS.green;
  }
}

export function getZoneLabel(zone: VibrationZone): string {
  switch (zone) {
    case 'alarm':
      return 'Alarm';
    case 'warning':
      return 'Warning';
    case 'normal':
    default:
      return 'Normal';
  }
}

/**
 * Classifies a vibration value against machine limits.
 */
export function classifyZone(
  value: number | null | undefined,
  warnLimit: number,
  alarmLimit: number,
): VibrationZone {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'normal';
  }
  if (value >= alarmLimit) return 'alarm';
  if (value >= warnLimit) return 'warning';
  return 'normal';
}

/**
 * Computes the 0-100 health score matching the SQL formula:
 * round(100 * (1 - clamp((val - baseline_mean) / (alarm_limit - baseline_mean), 0, 1)))
 */
export function computeHealthScore(
  representativeValue: number | null | undefined,
  baselineMean: number | null | undefined,
  alarmLimit: number,
): number | null {
  if (
    representativeValue === null ||
    representativeValue === undefined ||
    baselineMean === null ||
    baselineMean === undefined ||
    !Number.isFinite(representativeValue) ||
    !Number.isFinite(baselineMean) ||
    alarmLimit <= baselineMean
  ) {
    return null;
  }
  const ratio = (representativeValue - baselineMean) / (alarmLimit - baselineMean);
  const clamped = Math.min(1, Math.max(0, ratio));
  return Math.round(100 * (1 - clamped));
}

export function getRunStateMeta(state: MachineRunState): {
  label: string;
  color: string;
  bgTint: string;
} {
  switch (state) {
    case 'running':
      return {
        label: 'Running',
        color: COLORS.green,
        bgTint: 'rgba(34, 197, 94, 0.12)',
      };
    case 'offline':
      return {
        label: 'Offline',
        color: COLORS.red,
        bgTint: 'rgba(239, 68, 68, 0.12)',
      };
    case 'stopped':
    default:
      return {
        label: 'Stopped',
        color: COLORS.textSecondary,
        bgTint: 'rgba(148, 163, 184, 0.12)',
      };
  }
}

export function getAlertSeverityMeta(severity: AlertSeverity): {
  label: string;
  color: string;
} {
  switch (severity) {
    case 'critical':
      return { label: 'Critical', color: COLORS.red };
    case 'warning':
      return { label: 'Warning', color: COLORS.amber };
    case 'info':
    default:
      return { label: 'Info', color: COLORS.accent };
  }
}
