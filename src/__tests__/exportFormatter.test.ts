import { describe, expect, it } from 'vitest';
import type { Alert, Machine, Reading, TagChangeRow, TrendPoint } from '../data/types';
import { formatExportData, formatExportFilename } from '../utils/exportFormatter';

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

describe('exportFormatter', () => {
  it('builds the required Excel filename pattern', () => {
    const fixedDate = new Date(2026, 10, 11, 14, 5, 0); // Nov 11 2026 14:05 local
    expect(formatExportFilename('motor-01', '1h', fixedDate)).toBe(
      'cogxar_motor-01_1h_20261111_1405.xlsx',
    );
    expect(formatExportFilename('Motor 02 / B', '7d', fixedDate)).toBe(
      'cogxar_Motor_02___B_7d_20261111_1405.xlsx',
    );
  });

  it('formats raw readings with headers, local + UTC timestamps, Running/Stopped state, and tags', () => {
    const readings: Reading[] = [
      {
        id: 1,
        machine_id: 'motor-01',
        ts: '2026-11-11T10:00:10Z',
        vib_rms: 1.45,
        tag: 10,
      },
      {
        id: 2,
        machine_id: 'motor-01',
        ts: '2026-11-11T10:00:00Z',
        vib_rms: 0.22,
        tag: null,
      },
    ];
    const alerts: Alert[] = [
      {
        id: 10,
        machine_id: 'motor-01',
        ts: '2026-11-11T09:50:00Z',
        severity: 'warning',
        reason: 'Vibration above warning limit',
        value: 2.91,
        acknowledged: false,
      },
    ];
    const tagChanges: TagChangeRow[] = [
      {
        ts: '2026-11-11T10:00:10Z',
        from_tag: 2,
        to_tag: 10,
      },
    ];

    const payload = formatExportData({
      machine: MACHINE,
      range: '1h',
      resolution: 'raw',
      readings,
      alerts,
      tagChanges,
      now: new Date(2026, 10, 11, 15, 30, 0),
    });

    expect(payload.fileName).toBe('cogxar_motor-01_1h_20261111_1530.xlsx');
    expect(payload.readingsHeaders).toEqual([
      'Machine',
      'Timestamp (local)',
      'Timestamp (UTC ISO-8601)',
      'Vibration (mm/s)',
      'State',
      'Tag (decimal)',
      'Tag (bits)',
    ]);
    expect(payload.readingsRows).toHaveLength(2);
    expect(payload.readingsRows[0]).toMatchObject({
      machine: 'motor-01',
      timestampUtc: '2026-11-11T10:00:10.000Z',
      vibration: 1.45,
      state: 'Running',
      tagDecimal: 10,
      tagBits: '1010',
    });
    expect(payload.readingsRows[0].timestampLocal).not.toBe('—');
    expect(payload.readingsRows[1].state).toBe('Stopped');
    expect(payload.readingsRows[1].tagDecimal).toBe('—');
    expect(payload.readingsRows[1].tagBits).toBe('—');

    expect(payload.alertsHeaders).toEqual([
      'Machine',
      'Timestamp (local)',
      'Timestamp (UTC ISO-8601)',
      'Severity',
      'Reason',
      'Value (mm/s)',
    ]);
    expect(payload.alertsRows[0]).toMatchObject({
      machine: 'motor-01',
      timestampUtc: '2026-11-11T09:50:00.000Z',
      severity: 'warning',
      reason: 'Vibration above warning limit',
      value: 2.91,
    });

    // Tag changes sheet
    expect(payload.tagChangesHeaders).toEqual([
      'Machine',
      'Timestamp (local)',
      'Timestamp (UTC ISO-8601)',
      'From Tag (decimal)',
      'From Tag (bits)',
      'From Label',
      'To Tag (decimal)',
      'To Tag (bits)',
      'To Label',
    ]);
    expect(payload.tagChangesRows).toHaveLength(1);
    expect(payload.tagChangesRows[0]).toMatchObject({
      machine: 'motor-01',
      timestampUtc: '2026-11-11T10:00:10.000Z',
      fromTag: 2,
      fromBits: '0010',
      fromLabel: 'Tag 2',
      toTag: 10,
      toBits: '1010',
      toLabel: 'Tag 10',
    });
  });

  it('formats 1-minute average trend buckets cleanly with and without tag_mode', () => {
    const trendPoints: TrendPoint[] = [
      { bucket: '2026-11-11T09:00:00Z', avg_vib: 0.42, max_vib: 0.48, tag_mode: null },
      { bucket: '2026-11-11T09:01:00Z', avg_vib: 1.62, max_vib: 1.75, tag_mode: 6 },
    ];

    const payload = formatExportData({
      machine: MACHINE,
      range: '7d',
      resolution: '1m',
      trendPoints,
      alerts: [],
    });

    expect(payload.readingsRows[0].state).toBe('Stopped');
    expect(payload.readingsRows[0].tagDecimal).toBe('—');
    expect(payload.readingsRows[0].tagBits).toBe('—');

    expect(payload.readingsRows[1].state).toBe('Running');
    expect(payload.readingsRows[1].timestampUtc).toBe('2026-11-11T09:01:00.000Z');
    expect(payload.readingsRows[1].tagDecimal).toBe(6);
    expect(payload.readingsRows[1].tagBits).toBe('0110');
  });
});
