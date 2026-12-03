import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  PauseCircle,
} from 'lucide-react';
import type { ScoreInputs, ScoreRow } from '../../data/types';

interface ScoresTableProps {
  scores: ScoreRow[];
  inputs: ScoreInputs | null;
}

const METHOD_META: Record<
  string,
  { label: string; description: string }
> = {
  original_linear: {
    label: 'Original Linear',
    description: 'Straight line from baseline (100) to alarm limit (0). Simple, but penalizes small early drift heavily.',
  },
  anchored_zone: {
    label: 'Anchored Zone',
    description: 'Piecewise linear anchored at ISO/alarm thresholds: 100→60 in normal range, 60→20 in warning range, 20→0 in alarm range.',
  },
  exponential: {
    label: 'Exponential Decay',
    description: 'Smooth exponential drop-off based on parameter k. Declines gradually at low vibration and accelerates near alarm.',
  },
  zscore: {
    label: 'Statistical Z-Score',
    description: 'Standard deviations from baseline mean. Highly sensitive to anomalous deviations from baseline stability.',
  },
  weighted: {
    label: 'Weighted Multi-Factor',
    description: 'Combines vibration level (60%), 7-day regression trend to warning limit (25%), and 60-minute stability (15%).',
  },
  runtime_adjusted: {
    label: 'Runtime Adjusted',
    description: 'Anchored zone penalized by machine utilization when daily running hours exceed expected operating shift.',
  },
  iso_zone: {
    label: 'ISO 10816/20816 Zone',
    description: 'Standard velocity severity vibration class boundaries (Class I machine: rigid mount ≤ 15 kW placeholder).',
  },
};

function getStateBadge(method: string, score: number | null, zone: string) {
  if (method === 'iso_zone') {
    switch (zone) {
      case 'A':
        return (
          <span className="state-badge green">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Class A (Good)</span>
          </span>
        );
      case 'B':
        return (
          <span className="state-badge green">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Class B (Acceptable)</span>
          </span>
        );
      case 'C':
        return (
          <span className="state-badge amber">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>Class C (Unsatisfactory)</span>
          </span>
        );
      case 'D':
      default:
        return (
          <span className="state-badge red">
            <AlertOctagon size={14} aria-hidden="true" />
            <span>Class D (Unacceptable)</span>
          </span>
        );
    }
  }

  if (score === null) {
    return (
      <span className="state-badge grey">
        <HelpCircle size={14} aria-hidden="true" />
        <span>Not Available</span>
      </span>
    );
  }

  if (score >= 60) {
    return (
      <span className="state-badge green">
        <CheckCircle2 size={14} aria-hidden="true" />
        <span>Good ({score})</span>
      </span>
    );
  }
  if (score >= 20) {
    return (
      <span className="state-badge amber">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>Watch ({score})</span>
      </span>
    );
  }
  return (
    <span className="state-badge red">
      <AlertOctagon size={14} aria-hidden="true" />
      <span>Poor ({score})</span>
    </span>
  );
}

function renderCalculationDetails(
  method: string,
  row: ScoreRow,
  inputs: ScoreInputs | null,
) {
  if (!inputs || inputs.v === null) {
    return (
      <div className="calc-breakdown">
        <p>No active running samples available for this calculation.</p>
      </div>
    );
  }

  const { v, b, sd, w, a, slope_per_day, cv_now, cv_base, avg_daily_h, config } = inputs;
  const ratio = (v - b) / (a - b);

  switch (method) {
    case 'original_linear': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> v = {v.toFixed(3)}, b = {b.toFixed(3)}, a = {a.toFixed(3)}</div>
          <div><strong>Ratio:</strong> (v − b) / (a − b) = ({v.toFixed(3)} − {b.toFixed(3)}) / ({a.toFixed(3)} − {b.toFixed(3)}) = {ratio.toFixed(4)}</div>
          <div><strong>Formula:</strong> 100 × (1 − {Math.min(1, Math.max(0, ratio)).toFixed(4)}) = <strong>{row.score}</strong></div>
        </div>
      );
    }
    case 'anchored_zone': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> v = {v.toFixed(3)}, b = {b.toFixed(3)}, w = {w.toFixed(3)}, a = {a.toFixed(3)}</div>
          <div>
            <strong>Segment:</strong>{' '}
            {v <= b ? 'v ≤ b (Baseline)' : v < w ? 'b < v < w (Normal to Warn)' : v < a ? 'w ≤ v < a (Warn to Alarm)' : 'v ≥ a (Alarm)'}
          </div>
          <div><strong>Result:</strong> <strong>{row.score}</strong> (Piecewise anchored: b=100, w=60, a=20, 1.5a=0)</div>
        </div>
      );
    }
    case 'exponential': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> v = {v.toFixed(3)}, b = {b.toFixed(3)}, a = {a.toFixed(3)}, k = {config.k_exp}</div>
          <div><strong>Normalized ratio:</strong> x = {Math.max(0, ratio).toFixed(4)}</div>
          <div><strong>Formula:</strong> 100 × exp(−{config.k_exp} × {Math.max(0, ratio).toFixed(4)}) = <strong>{row.score}</strong></div>
        </div>
      );
    }
    case 'zscore': {
      const z = (v - b) / sd;
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> v = {v.toFixed(3)}, b = {b.toFixed(3)}, sd = {sd.toFixed(4)}, z_full = {config.z_full}, z_zero = {config.z_zero}</div>
          <div><strong>Z-statistic:</strong> z = ({v.toFixed(3)} − {b.toFixed(3)}) / {sd.toFixed(4)} = {z.toFixed(2)}</div>
          <div><strong>Linear interpolation:</strong> z={z.toFixed(2)} between [{config.z_full}, {config.z_zero}] → <strong>{row.score}</strong></div>
        </div>
      );
    }
    case 'weighted': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> Level score (anchored), Trend slope = {slope_per_day !== null ? `${slope_per_day.toFixed(5)} mm/s/day` : 'N/A (need ≥ 3 days)'}, Stability CV now = {cv_now !== null ? cv_now.toFixed(4) : 'N/A'} (base CV = {cv_base.toFixed(4)})</div>
          <div><strong>Weights:</strong> Level: {config.w_level}, Trend: {config.w_trend}, Stability: {config.w_stab}</div>
          <div><strong>Result:</strong> <strong>{row.score}</strong> ({row.note})</div>
        </div>
      );
    }
    case 'runtime_adjusted': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> Anchored score, Avg daily hours = {avg_daily_h !== null ? `${avg_daily_h.toFixed(1)} h` : 'N/A'}, Expected = {config.expected_daily_hours} h, Max = {config.max_daily_hours} h, Penalty = {config.usage_penalty}</div>
          <div><strong>Result:</strong> <strong>{row.score}</strong> ({row.note})</div>
        </div>
      );
    }
    case 'iso_zone': {
      return (
        <div className="calc-breakdown">
          <div><strong>Inputs:</strong> v = {v.toFixed(3)} mm/s</div>
          <div><strong>ISO 10816/20816 Boundaries:</strong> A/B = {config.iso_ab} mm/s, B/C = {config.iso_bc} mm/s, C/D = {config.iso_cd} mm/s</div>
          <div><strong>Assigned Zone:</strong> <strong>Class {row.zone}</strong></div>
        </div>
      );
    }
    default:
      return null;
  }
}

export function ScoresTable({ scores, inputs }: ScoresTableProps) {
  const isStoppedOrOffline = inputs && (!inputs.is_running || inputs.is_last_known);

  return (
    <div className="scores-table-container">
      {isStoppedOrOffline && (
        <div className="motor-stopped-alert">
          <PauseCircle size={16} aria-hidden="true" />
          <span>
            <strong>Machine Not Running:</strong> Scores shown below reflect the last known running sample
            prior to shutdown.
          </span>
        </div>
      )}

      <table className="scores-table" aria-label="Health score methods comparison table">
        <thead>
          <tr>
            <th scope="col" style={{ width: '22%' }}>Method</th>
            <th scope="col" style={{ width: '22%' }}>Score</th>
            <th scope="col" style={{ width: '18%' }}>Status</th>
            <th scope="col" style={{ width: '38%' }}>Formula & Details</th>
          </tr>
        </thead>
        <tbody>
          {scores.map((row) => {
            const meta = METHOD_META[row.method] || { label: row.method, description: '' };
            const isIso = row.method === 'iso_zone';

            return (
              <tr key={row.method} className={`score-row ${isIso ? 'iso-row' : ''}`}>
                <td className="method-cell">
                  <div className="method-name">{meta.label}</div>
                  <div className="method-desc">{meta.description}</div>
                </td>

                <td className="score-value-cell">
                  {isIso ? (
                    <div className="iso-badge-wrapper">
                      <span className={`iso-letter-badge zone-${row.zone.toLowerCase()}`}>
                        Zone {row.zone}
                      </span>
                    </div>
                  ) : row.score !== null ? (
                    <div className="score-bar-wrapper">
                      <div className="score-number-row">
                        <span className="score-number">{row.score}</span>
                        {inputs?.is_last_known && (
                          <span className="last-known-pill" title="Computed from last known running sample">
                            Last known
                          </span>
                        )}
                      </div>
                      <div className="score-progress-track" aria-hidden="true">
                        <div
                          className={`score-progress-fill ${row.zone}`}
                          style={{ width: `${Math.min(100, Math.max(0, row.score))}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="score-na-wrapper">
                      <span className="score-na">N/A</span>
                      <span className="score-na-reason">{row.note || 'Missing inputs'}</span>
                    </div>
                  )}
                </td>

                <td className="status-cell">
                  {getStateBadge(row.method, row.score, row.zone)}
                </td>

                <td className="formula-cell">
                  <div className="formula-code">
                    <code>{row.formula}</code>
                  </div>
                  {row.note && <div className="row-note">{row.note}</div>}

                  <details className="calc-details-expander">
                    <summary>
                      <span>Show calculation breakdown</span>
                      <ChevronDown size={14} className="details-chevron" aria-hidden="true" />
                    </summary>
                    {renderCalculationDetails(row.method, row, inputs)}
                  </details>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

