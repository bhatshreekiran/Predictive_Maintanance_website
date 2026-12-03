import { describe, expect, it } from 'vitest';
import {
  formatChartAxisTick,
  formatDayLabel,
  formatDuration,
  formatFilenameTimestamp,
  formatLocalDateTime,
  formatLocalTime,
  formatRelativeAge,
} from '../utils/time';

describe('time and duration formatting', () => {
  it('formats durations across seconds, minutes, hours, and days', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(42)).toBe('42 s');
    expect(formatDuration(90)).toBe('1 min');
    expect(formatDuration(5 * 3600 + 12 * 60)).toBe('5 h 12 min');
    expect(formatDuration(3 * 3600)).toBe('3 h');
    expect(formatDuration(27 * 3600)).toBe('1 d 3 h');
  });

  it('formats relative ages accurately', () => {
    expect(formatRelativeAge(null)).toBe('never');
    expect(formatRelativeAge(4)).toBe('4 s ago');
    expect(formatRelativeAge(125)).toBe('2 min ago');
    expect(formatRelativeAge(7200)).toBe('2 h ago');
    expect(formatRelativeAge(172800)).toBe('2 d ago');
  });

  it('handles valid and invalid ISO timestamps', () => {
    expect(formatLocalDateTime(null)).toBe('—');
    expect(formatLocalDateTime('not-a-date')).toBe('—');
    const formatted = formatLocalDateTime('2026-11-11T10:00:00Z');
    expect(formatted).not.toBe('—');
    expect(formatted.length).toBeGreaterThan(5);
  });

  it('formats local time with or without date based on same-day comparison', () => {
    const ref = new Date(2026, 10, 11, 15, 0, 0).getTime();
    const sameDayIso = new Date(2026, 10, 11, 9, 30, 0).toISOString();
    const prevDayIso = new Date(2026, 10, 10, 9, 30, 0).toISOString();

    expect(formatLocalTime(sameDayIso, ref)).toMatch(/09:30/);
    expect(formatLocalTime(prevDayIso, ref)).toMatch(/09:30/);
    expect(formatLocalTime(prevDayIso, ref).length).toBeGreaterThan(5);
  });

  it('formats chart axis ticks and export filename timestamps', () => {
    const tick1d = formatChartAxisTick('2026-11-11T10:15:00Z', '1d');
    const tick7d = formatChartAxisTick('2026-11-11T10:15:00Z', '7d');
    expect(tick1d).toMatch(/:/);
    expect(tick7d.length).toBeGreaterThan(2);

    const dt = new Date(2026, 10, 11, 8, 5, 0);
    expect(formatFilenameTimestamp(dt)).toBe('20261111_0805');
    expect(formatDayLabel('2026-11-11')).toContain('11');
  });
});
