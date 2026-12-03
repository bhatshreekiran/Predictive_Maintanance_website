import { AlertTriangle, CheckCircle } from 'lucide-react';
import type { ScoreRow } from '../../data/types';

interface AgreementIndicatorProps {
  scores: ScoreRow[];
}

export function computeScoreAgreement(scores: ScoreRow[]) {
  const numeric = scores.filter(
    (s) => s.method !== 'iso_zone' && typeof s.score === 'number' && Number.isFinite(s.score),
  ) as (ScoreRow & { score: number })[];

  if (numeric.length === 0) {
    return {
      count: 0,
      minScore: null,
      maxScore: null,
      spread: null,
      minMethod: null,
      maxMethod: null,
      disagrees: false,
    };
  }

  let minRow = numeric[0];
  let maxRow = numeric[0];

  for (const row of numeric) {
    if (row.score < minRow.score) minRow = row;
    if (row.score > maxRow.score) maxRow = row;
  }

  const spread = maxRow.score - minRow.score;
  const disagrees = spread > 25;

  return {
    count: numeric.length,
    minScore: minRow.score,
    maxScore: maxRow.score,
    spread,
    minMethod: minRow.method,
    maxMethod: maxRow.method,
    disagrees,
  };
}

const METHOD_LABELS: Record<string, string> = {
  original_linear: 'Original Linear',
  anchored_zone: 'Anchored Zone',
  exponential: 'Exponential',
  zscore: 'Z-Score',
  weighted: 'Weighted Multi-Factor',
  runtime_adjusted: 'Runtime Adjusted',
};

export function AgreementIndicator({ scores }: AgreementIndicatorProps) {
  const agreement = computeScoreAgreement(scores);

  if (agreement.count < 2) {
    return (
      <div className="score-agreement-card neutral">
        <span className="agreement-title">Method Agreement</span>
        <span className="agreement-subtitle">
          {agreement.count === 1
            ? `Single method available (${agreement.maxScore} pts)`
            : 'Not enough numeric score data to evaluate spread'}
        </span>
      </div>
    );
  }

  const minLabel = METHOD_LABELS[agreement.minMethod!] || agreement.minMethod;
  const maxLabel = METHOD_LABELS[agreement.maxMethod!] || agreement.maxMethod;

  if (agreement.disagrees) {
    return (
      <div className="score-agreement-card warning" role="alert">
        <div className="agreement-header">
          <AlertTriangle size={20} className="text-amber" aria-hidden="true" />
          <strong className="agreement-title text-amber">Methods Disagree</strong>
        </div>
        <p className="agreement-desc">
          Spread is <strong>{agreement.spread} points</strong> (min {agreement.minScore} to max{' '}
          {agreement.maxScore}). Highest:{' '}
          <span className="method-pill">{maxLabel} ({agreement.maxScore})</span>, Lowest:{' '}
          <span className="method-pill">{minLabel} ({agreement.minScore})</span>.
        </p>
      </div>
    );
  }

  return (
    <div className="score-agreement-card ok">
      <div className="agreement-header">
        <CheckCircle size={20} className="text-green" aria-hidden="true" />
        <strong className="agreement-title text-green">Methods Agree</strong>
      </div>
      <p className="agreement-desc">
        Spread is only <strong>{agreement.spread} points</strong> across {agreement.count} numeric methods
        (range: {agreement.minScore} – {agreement.maxScore}).
      </p>
    </div>
  );
}

