import { describe, expect, it } from 'vitest';
import { createMockRepository } from '../data/mockRepository';
import type { MockScenario } from '../data/types';

const FIXED_NOW = new Date('2026-11-11T12:00:00Z').getTime();

describe('MockRepository variants', () => {
  it.each<[MockScenario, string, string, boolean]>([
    ['normal', 'running', 'normal', false],
    ['warning', 'running', 'warning', false],
    ['alarm', 'running', 'alarm', false],
    ['stopped', 'stopped', 'normal', true],
    ['offline', 'offline', 'normal', true],
  ])(
    'produces expected status for %s scenario',
    async (scenario, expectedStatus, expectedZone, expectedIsLastKnown) => {
      const repo = createMockRepository(scenario, () => FIXED_NOW);
      const machines = await repo.getMachines();
      expect(machines).toHaveLength(1);
      expect(machines[0].id).toBe('motor-01');

      const status = await repo.getMachineStatus('motor-01');
      expect(status).not.toBeNull();
      expect(status!.status).toBe(expectedStatus);
      expect(status!.zone).toBe(expectedZone);
      expect(status!.is_last_known).toBe(expectedIsLastKnown);

      const runtime = await repo.getRuntime('motor-01');
      expect(runtime).not.toBeNull();
      expect(runtime!.availability_24h_pct).toBeGreaterThan(0);

      const daily = await repo.getRuntimeDaily('motor-01', 7);
      expect(daily).toHaveLength(7);

      const timeline = await repo.getRunTimeline('motor-01', 24);
      expect(timeline.length).toBeGreaterThan(0);

      const trend = await repo.getTrend('motor-01', '1d');
      expect(trend.length).toBeGreaterThan(10);

      const readings = await repo.getReadings('motor-01', '1h', 15, 0);
      expect(readings).toHaveLength(15);

      const alerts = await repo.getAlerts('motor-01', '7d', 5);
      expect(alerts.length).toBeGreaterThan(0);
    },
  );

  it('handles empty scenario cleanly', async () => {
    const repo = createMockRepository('empty', () => FIXED_NOW);
    const status = await repo.getMachineStatus('motor-01');
    expect(status?.latest).toBeNull();
    expect(status?.representative_value).toBeNull();
    expect(status?.tag).toBeNull();
    expect(await repo.getTrend('motor-01', '1d')).toEqual([]);
    expect(await repo.getReadings('motor-01', '1d')).toEqual([]);
    expect(await repo.getAlerts('motor-01', '7d')).toEqual([]);
    expect(await repo.getTagSummary('motor-01', '1d')).toEqual([]);
    expect(await repo.getTagChanges('motor-01', '1d')).toEqual([]);
  });

  it('handles all-null-tags scenario where all tags are null', async () => {
    const repo = createMockRepository('all-null-tags', () => FIXED_NOW);
    const status = await repo.getMachineStatus('motor-01');
    expect(status?.status).toBe('running');
    expect(status?.tag).toBeNull();

    const readings = await repo.getReadings('motor-01', '1h', 50, 0);
    expect(readings.length).toBeGreaterThan(0);
    expect(readings.every((r) => r.tag === null)).toBe(true);

    const trend = await repo.getTrend('motor-01', '1d');
    expect(trend.length).toBeGreaterThan(0);
    expect(trend.every((p) => p.tag_mode === null)).toBe(true);

    const summary = await repo.getTagSummary('motor-01', '1d');
    expect(summary).toEqual([]);

    const changes = await repo.getTagChanges('motor-01', '1d');
    expect(changes).toEqual([]);
  });

  it('provides tag telemetry and change events in normal scenario', async () => {
    const repo = createMockRepository('normal', () => FIXED_NOW);
    const status = await repo.getMachineStatus('motor-01');
    expect(status?.tag).not.toBeNull();
    expect(status?.tag?.value).toBeGreaterThanOrEqual(0);
    expect(status?.tag?.value).toBeLessThanOrEqual(15);
    expect(status?.tag?.is_last_known).toBe(false);

    const readings = await repo.getReadings('motor-01', '1h', 50, 0);
    const hasNonNullTag = readings.some((r) => r.tag !== null);
    const hasNullTag = readings.some((r) => r.tag === null);
    expect(hasNonNullTag).toBe(true);
    expect(hasNullTag).toBe(true);

    const summary = await repo.getTagSummary('motor-01', '1d');
    expect(summary.length).toBeGreaterThan(0);
    expect(summary[0].samples).toBeGreaterThan(0);
    expect(summary[0].seconds).toBeGreaterThan(0);

    const changes = await repo.getTagChanges('motor-01', '1d', 10);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0].from_tag).not.toBe(changes[0].to_tag);
  });

  it('throws in error scenario and respects AbortSignal', async () => {
    const errorRepo = createMockRepository('error', () => FIXED_NOW);
    await expect(errorRepo.getMachines()).rejects.toThrow(/Simulated backend/);
    await expect(errorRepo.getMachineStatus('motor-01')).rejects.toThrow(/Simulated backend/);

    const normalRepo = createMockRepository('normal', () => FIXED_NOW);
    const controller = new AbortController();
    controller.abort();
    await expect(
      normalRepo.getMachineStatus('motor-01', { signal: controller.signal }),
    ).rejects.toThrow(/aborted/i);
  });

  it('supports score methods across scenarios', async () => {
    // Normal scenario
    const normalRepo = createMockRepository('normal', () => FIXED_NOW);
    const config = await normalRepo.getScoreConfig('motor-01');
    expect(config).not.toBeNull();
    expect(config?.k_exp).toBe(1.6);

    const normalInputs = await normalRepo.getScoreInputs('motor-01');
    expect(normalInputs?.is_running).toBe(true);
    expect(normalInputs?.v).toBe(1.72);

    const normalScores = await normalRepo.getScores('motor-01');
    expect(normalScores).toHaveLength(7);
    const anchored = normalScores.find((s) => s.method === 'anchored_zone');
    expect(anchored?.score).toBeGreaterThan(60);
    expect(anchored?.zone).toBe('green');

    const normalSeries = await normalRepo.getScoreSeries('motor-01', '1d');
    expect(normalSeries.length).toBeGreaterThan(10);
    expect(normalSeries.some((p) => p.method === 'vibration')).toBe(true);

    // Stopped scenario
    const stoppedRepo = createMockRepository('stopped', () => FIXED_NOW);
    const stoppedInputs = await stoppedRepo.getScoreInputs('motor-01');
    expect(stoppedInputs?.is_running).toBe(false);
    expect(stoppedInputs?.is_last_known).toBe(true);

    // Empty scenario
    const emptyRepo = createMockRepository('empty', () => FIXED_NOW);
    const emptyInputs = await emptyRepo.getScoreInputs('motor-01');
    expect(emptyInputs?.v).toBeNull();
    const emptyScores = await emptyRepo.getScores('motor-01');
    expect(emptyScores.every((s) => s.score === null)).toBe(true);
    expect(await emptyRepo.getScoreSeries('motor-01', '7d')).toEqual([]);

    // Error scenario
    const errRepo = createMockRepository('error', () => FIXED_NOW);
    await expect(errRepo.getScores('motor-01')).rejects.toThrow(/Simulated backend/);
  });
});
