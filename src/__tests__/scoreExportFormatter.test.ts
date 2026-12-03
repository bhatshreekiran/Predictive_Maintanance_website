import { describe, expect, it } from 'vitest';
import type { Alert, ScoreConfig, ScoreInputs, ScoreSeriesPoint } from '../data/types';
import type { ScoreAnnotation } from '../features/scores/scoreAnnotations';
import {
  formatScoreExportData,
  generateScoreExportFilename,
} from '../features/scores/scoreExportFormatter';

describe('scoreExportFormatter', () => {
  const dummyConfig: ScoreConfig = {
    machine_id: 'motor-01',
    k_exp: 1.6,
    z_full: 1,
    z_zero: 6,
    w_level: 0.6,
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

  const dummyInputs: ScoreInputs = {
    v: 2.06,
    b: 1.383,
    sd: 0.08,
    w: 2.8,
    a: 4.5,
    slope_per_day: 0.015,
    cv_now: 0.045,
    cv_base: 0.08 / 1.383,
    avg_daily_h: 8.5,
    is_last_known: false,
    is_running: true,
    config: dummyConfig,
  };

  const dummySeries: ScoreSeriesPoint[] = [
    { bucket: '2026-11-12T10:00:00.000Z', method: 'anchored_zone', score: 81 },
    { bucket: '2026-11-12T10:00:00.000Z', method: 'original_linear', score: 78 },
    { bucket: '2026-11-12T10:00:00.000Z', method: 'vibration', score: 2.06 },
  ];

  const dummyAlerts: Alert[] = [
    {
      id: 1,
      machine_id: 'motor-01',
      ts: '2026-11-12T09:30:00.000Z',
      severity: 'warning',
      reason: 'Vibration above warning limit',
      value: 3.12,
      acknowledged: false,
    },
  ];

  const dummyAnnotations: ScoreAnnotation[] = [
    {
      id: 'ann-1',
      machineId: 'motor-01',
      type: 'Known healthy',
      label: 'Post commissioning',
      startIso: '2026-11-10T00:00:00.000Z',
      endIso: '2026-11-11T00:00:00.000Z',
      note: 'Reference healthy condition',
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ];

  it('generates filename according to cogxar_scores_<machine>_<range>_<yyyyMMdd_HHmm>.xlsx format', () => {
    const fixedDate = new Date(2026, 10, 13, 9, 30); // 2026-11-13 09:30
    const name = generateScoreExportFilename('motor-01', '7d', fixedDate);
    expect(name).toBe('cogxar_scores_motor-01_7d_20261113_0930.xlsx');
  });

  it('populates 4 sheets with expected headers and rows', () => {
    const payload = formatScoreExportData({
      machineId: 'motor-01',
      range: '7d',
      series: dummySeries,
      inputs: dummyInputs,
      config: dummyConfig,
      alerts: dummyAlerts,
      annotations: dummyAnnotations,
      nowDate: new Date(2026, 10, 13, 9, 30),
    });

    expect(payload.filename).toContain('cogxar_scores_motor-01_7d_');

    // Sheet 1: Scores
    expect(payload.scoresHeaders).toContain('Timestamp (Local)');
    expect(payload.scoresHeaders).toContain('Timestamp (UTC)');
    expect(payload.scoresHeaders).toContain('Anchored Zone');
    expect(payload.scoresRows).toHaveLength(1);
    expect(payload.scoresRows[0][3]).toBe(81); // anchored_zone
    expect(payload.scoresRows[0][4]).toBe(78); // original_linear

    // Sheet 2: Inputs and Parameters
    expect(payload.inputsAndParamsHeaders).toContain('Category');
    expect(payload.inputsAndParamsRows.length).toBeGreaterThan(15);

    // Sheet 3: Alerts
    expect(payload.alertsRows).toHaveLength(1);
    expect(payload.alertsRows[0][2]).toBe('warning');

    // Sheet 4: Annotations
    expect(payload.annotationsRows).toHaveLength(1);
    expect(payload.annotationsRows[0][1]).toBe('Post commissioning');
  });
});

