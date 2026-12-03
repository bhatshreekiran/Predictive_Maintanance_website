import { describe, expect, it } from 'vitest';
import { buildStatusMessage } from '../config/messages';
import type { Machine, MachineStatus } from '../data/types';

const MACHINE: Machine = {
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

function makeStatus(overrides: Partial<MachineStatus>): MachineStatus {
  return {
    machine: MACHINE,
    latest: { ts: '2026-11-11T10:00:00Z', vib_rms: 1.4 },
    data_age_seconds: 5,
    status: 'running',
    status_since: '2026-11-11T05:00:00Z',
    running_for_seconds: 18000,
    zone: 'normal',
    representative_value: 1.4,
    is_last_known: false,
    health_score: 99,
    pct_vs_baseline: 1,
    trend_per_day: 0,
    ...overrides,
  };
}

describe('status message selection', () => {
  it('returns empty message when no readings exist', () => {
    expect(buildStatusMessage(makeStatus({ latest: null }))).toBe(
      'No readings yet for this machine.',
    );
  });

  it('formats offline message with missing duration', () => {
    const msg = buildStatusMessage(
      makeStatus({ status: 'offline', data_age_seconds: 420 }),
    );
    expect(msg).toBe('No data received for 7 min. Check the sensor and network.');
  });

  it('formats stopped message with local time', () => {
    const msg = buildStatusMessage(
      makeStatus({ status: 'stopped', status_since: '2026-11-11T08:00:00Z' }),
    );
    expect(msg).toMatch(/^Motor is stopped since /);
  });

  it('formats running + normal variants', () => {
    expect(
      buildStatusMessage(makeStatus({ pct_vs_baseline: 5, trend_per_day: 0 })),
    ).toBe('Vibration is normal.');

    expect(
      buildStatusMessage(makeStatus({ pct_vs_baseline: 22.4, trend_per_day: -0.01 })),
    ).toBe("Vibration is normal. 22% above this motor's healthy level.");

    expect(
      buildStatusMessage(makeStatus({ pct_vs_baseline: 24.1, trend_per_day: 0.05 })),
    ).toBe("Vibration is normal. 24% above this motor's healthy level and rising.");

    expect(
      buildStatusMessage(makeStatus({ pct_vs_baseline: 4, trend_per_day: 0.05 })),
    ).toBe('Vibration is normal and rising.');
  });

  it('formats warning and alarm messages', () => {
    expect(buildStatusMessage(makeStatus({ zone: 'warning' }))).toBe(
      'Vibration is above the warning limit. Plan an inspection.',
    );
    expect(buildStatusMessage(makeStatus({ zone: 'alarm' }))).toBe(
      'Vibration is above the alarm limit. Inspect the motor now.',
    );
  });
});
