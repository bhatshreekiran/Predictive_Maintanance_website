import { describe, expect, it } from 'vitest';
import { COLORS } from '../config/appConfig';
import {
  classifyZone,
  computeHealthScore,
  getAlertSeverityMeta,
  getRunStateMeta,
  getZoneColor,
  getZoneLabel,
} from '../utils/health';

describe('zone and health helpers', () => {
  it('classifies vibration values against warning and alarm limits', () => {
    expect(classifyZone(null, 2.8, 4.5)).toBe('normal');
    expect(classifyZone(1.4, 2.8, 4.5)).toBe('normal');
    expect(classifyZone(2.799, 2.8, 4.5)).toBe('normal');
    expect(classifyZone(2.8, 2.8, 4.5)).toBe('warning');
    expect(classifyZone(4.499, 2.8, 4.5)).toBe('warning');
    expect(classifyZone(4.5, 2.8, 4.5)).toBe('alarm');
    expect(classifyZone(7.2, 2.8, 4.5)).toBe('alarm');
  });

  it('computes clamped 0-100 health score', () => {
    expect(computeHealthScore(null, 1.386, 4.5)).toBeNull();
    expect(computeHealthScore(1.5, null, 4.5)).toBeNull();
    expect(computeHealthScore(1.5, 4.5, 4.5)).toBeNull();

    // At or below baseline => 100
    expect(computeHealthScore(1.386, 1.386, 4.5)).toBe(100);
    expect(computeHealthScore(0.9, 1.386, 4.5)).toBe(100);

    // Midpoint => ~50
    const mid = (1.386 + 4.5) / 2;
    expect(computeHealthScore(mid, 1.386, 4.5)).toBe(50);

    // At or above alarm => 0
    expect(computeHealthScore(4.5, 1.386, 4.5)).toBe(0);
    expect(computeHealthScore(6.0, 1.386, 4.5)).toBe(0);
  });

  it('returns consistent colors and labels for zones, run states, and alert severities', () => {
    expect(getZoneColor('normal')).toBe(COLORS.green);
    expect(getZoneColor('warning')).toBe(COLORS.amber);
    expect(getZoneColor('alarm')).toBe(COLORS.red);

    expect(getZoneLabel('normal')).toBe('Normal');
    expect(getZoneLabel('warning')).toBe('Warning');
    expect(getZoneLabel('alarm')).toBe('Alarm');

    expect(getRunStateMeta('running').label).toBe('Running');
    expect(getRunStateMeta('stopped').label).toBe('Stopped');
    expect(getRunStateMeta('offline').label).toBe('Offline');

    expect(getAlertSeverityMeta('critical').color).toBe(COLORS.red);
    expect(getAlertSeverityMeta('warning').color).toBe(COLORS.amber);
    expect(getAlertSeverityMeta('info').color).toBe(COLORS.accent);
  });
});
