import { describe, expect, it } from 'vitest';
import type { ScoreRow } from '../data/types';
import { computeScoreAgreement } from '../features/scores/AgreementIndicator';

describe('computeScoreAgreement', () => {
  it('detects agreement when spread <= 25 points', () => {
    const scores: ScoreRow[] = [
      { method: 'original_linear', score: 78, zone: 'green', note: null, formula: null },
      { method: 'anchored_zone', score: 81, zone: 'green', note: null, formula: null },
      { method: 'exponential', score: 70, zone: 'green', note: null, formula: null },
      { method: 'iso_zone', score: null, zone: 'B', note: null, formula: null },
    ];

    const result = computeScoreAgreement(scores);
    expect(result.count).toBe(3);
    expect(result.minScore).toBe(70);
    expect(result.maxScore).toBe(81);
    expect(result.spread).toBe(11);
    expect(result.minMethod).toBe('exponential');
    expect(result.maxMethod).toBe('anchored_zone');
    expect(result.disagrees).toBe(false);
  });

  it('detects disagreement when spread > 25 points', () => {
    const scores: ScoreRow[] = [
      { method: 'anchored_zone', score: 81, zone: 'green', note: null, formula: null },
      { method: 'zscore', score: 20, zone: 'amber', note: null, formula: null },
      { method: 'weighted', score: 75, zone: 'green', note: null, formula: null },
    ];

    const result = computeScoreAgreement(scores);
    expect(result.count).toBe(3);
    expect(result.minScore).toBe(20);
    expect(result.maxScore).toBe(81);
    expect(result.spread).toBe(61);
    expect(result.disagrees).toBe(true);
    expect(result.minMethod).toBe('zscore');
    expect(result.maxMethod).toBe('anchored_zone');
  });

  it('handles empty or missing score list gracefully', () => {
    const result = computeScoreAgreement([]);
    expect(result.count).toBe(0);
    expect(result.spread).toBeNull();
    expect(result.disagrees).toBe(false);
  });

  it('ignores null scores and non-numeric methods', () => {
    const scores: ScoreRow[] = [
      { method: 'original_linear', score: null, zone: 'grey', note: 'No data', formula: null },
      { method: 'iso_zone', score: null, zone: 'D', note: 'Class D', formula: null },
      { method: 'anchored_zone', score: 55, zone: 'amber', note: null, formula: null },
    ];

    const result = computeScoreAgreement(scores);
    expect(result.count).toBe(1);
    expect(result.minScore).toBe(55);
    expect(result.maxScore).toBe(55);
    expect(result.spread).toBe(0);
    expect(result.disagrees).toBe(false);
  });
});

