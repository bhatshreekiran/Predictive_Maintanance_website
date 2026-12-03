import { APP_CONFIG } from '../config/appConfig';
import type { MachineStatus } from '../data/types';
import { formatDuration, formatLocalTime } from '../utils/time';

export const STATUS_MESSAGES = {
  noReadings: 'No readings yet for this machine.',
  offline: (durationLabel: string) =>
    `No data received for ${durationLabel}. Check the sensor and network.`,
  stopped: (sinceLabel: string) => `Motor is stopped since ${sinceLabel}.`,
  runningNormal: 'Vibration is normal.',
  runningNormalElevated: (pct: number, rising: boolean) =>
    `Vibration is normal. ${pct}% above this motor's healthy level${rising ? ' and rising' : ''}.`,
  runningNormalRising: 'Vibration is normal and rising.',
  warning: 'Vibration is above the warning limit. Plan an inspection.',
  alarm: 'Vibration is above the alarm limit. Inspect the motor now.',
} as const;

export const BANNER_MESSAGES = {
  serverUnreachable:
    'Server unreachable. Showing last known readings while attempting to reconnect.',
  deviceOffline: (durationLabel: string) =>
    `Device offline — no sensor data received for ${durationLabel}.`,
  staleData: (durationLabel: string) =>
    `Stale data — latest reading is ${durationLabel} old.`,
} as const;

/**
 * Builds the plain-language status message for the Dashboard insight card.
 */
export function buildStatusMessage(status: MachineStatus): string {
  if (!status.latest) {
    return STATUS_MESSAGES.noReadings;
  }

  if (status.status === 'offline') {
    const ageLabel =
      status.data_age_seconds !== null
        ? formatDuration(status.data_age_seconds)
        : 'an unknown duration';
    return STATUS_MESSAGES.offline(ageLabel);
  }

  if (status.status === 'stopped') {
    const sinceLabel = status.status_since
      ? formatLocalTime(status.status_since)
      : 'unknown time';
    return STATUS_MESSAGES.stopped(sinceLabel);
  }

  // Running state: classify by vibration zone
  if (status.zone === 'alarm') {
    return STATUS_MESSAGES.alarm;
  }
  if (status.zone === 'warning') {
    return STATUS_MESSAGES.warning;
  }

  const pct = status.pct_vs_baseline;
  const rising = status.trend_per_day !== null && status.trend_per_day > 0;

  if (pct !== null && pct > APP_CONFIG.BASELINE_ELEVATED_PCT) {
    return STATUS_MESSAGES.runningNormalElevated(Math.round(pct), rising);
  }
  if (rising) {
    return STATUS_MESSAGES.runningNormalRising;
  }
  return STATUS_MESSAGES.runningNormal;
}
