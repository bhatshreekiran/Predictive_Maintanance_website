import { Link } from 'react-router-dom';
import { COLORS } from '../../config/appConfig';
import type { VibrationZone } from '../../data/types';
import { getZoneColor, getZoneLabel } from '../../utils/health';

interface HealthSemicircleGaugeProps {
  score: number | null;
  zone: VibrationZone;
  methodName?: string;
  isLastKnown?: boolean;
  isStopped?: boolean;
  showScoresLink?: boolean;
}

const METHOD_DISPLAY_NAMES: Record<string, string> = {
  original_linear: 'original linear',
  anchored_zone: 'anchored zone',
  exponential: 'exponential',
  zscore: 'z-score',
  weighted: 'weighted',
  runtime_adjusted: 'runtime adjusted',
  iso_zone: 'ISO zone',
};

/**
 * Accessible SVG semicircle gauge displaying the motor health score.
 * Shows configured method name, link to Scores page, and handles stopped/offline state.
 */
export function HealthSemicircleGauge({
  score,
  zone,
  methodName = 'anchored_zone',
  isLastKnown = false,
  isStopped = false,
  showScoresLink = true,
}: HealthSemicircleGaugeProps) {
  const clampedScore =
    score !== null && Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : null;

  // Gauge colour and status stay strictly based on vibration vs limits
  const zoneColor = clampedScore !== null ? getZoneColor(zone) : COLORS.textMuted;
  const zoneLabel = clampedScore !== null ? getZoneLabel(zone) : 'No Data';

  const radius = 64;
  const circumference = Math.PI * radius;
  const progress = clampedScore !== null ? (clampedScore / 100) * circumference : 0;

  const displayMethod = METHOD_DISPLAY_NAMES[methodName] || methodName;

  return (
    <section
      className="card"
      aria-labelledby="health-card-title"
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '8px',
        }}
      >
        <h2
          id="health-card-title"
          style={{
            margin: 0,
            fontSize: '0.875rem',
            fontWeight: 500,
            color: 'var(--text-secondary)',
          }}
        >
          Health Score
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {(isStopped || isLastKnown) && (
            <span
              style={{
                fontSize: '0.7rem',
                fontWeight: 600,
                color: COLORS.amber,
                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                padding: '2px 6px',
                borderRadius: '4px',
              }}
            >
              Not running
            </span>
          )}
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: zoneColor,
            }}
          >
            {zoneLabel}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <svg
          width="176"
          height="104"
          viewBox="0 0 176 104"
          role="img"
          aria-label={`Health score ${clampedScore ?? 'unavailable'} out of 100, zone ${zoneLabel}, method ${displayMethod}`}
        >
          {/* Background track */}
          <path
            d="M 24 88 A 64 64 0 0 1 152 88"
            fill="none"
            stroke={COLORS.bgPanel}
            strokeWidth="14"
            strokeLinecap="round"
          />
          {/* Value arc */}
          {clampedScore !== null && (
            <path
              d="M 24 88 A 64 64 0 0 1 152 88"
              fill="none"
              stroke={zoneColor}
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={`${progress} ${circumference}`}
            />
          )}
          <text
            x="88"
            y="78"
            textAnchor="middle"
            fill={COLORS.textPrimary}
            fontSize="28"
            fontWeight="700"
            className="tabular-nums"
          >
            {clampedScore !== null ? clampedScore : '—'}
          </text>
          <text
            x="88"
            y="97"
            textAnchor="middle"
            fill={COLORS.textMuted}
            fontSize="12"
          >
            {clampedScore !== null
              ? isStopped || isLastKnown
                ? 'last known (of 100)'
                : 'of 100'
              : 'No score'}
          </text>
        </svg>

        {/* Configured method name */}
        <div
          style={{
            marginTop: '4px',
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
            textAlign: 'center',
          }}
        >
          Health score: <strong>{displayMethod}</strong>
        </div>

        {/* Link to Scores page, hidden if SHOW_SCORE_LAB is false */}
        {showScoresLink && (
          <Link
            to="/scores"
            style={{
              marginTop: '4px',
              fontSize: '0.75rem',
              color: 'var(--accent)',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            Compare methods →
          </Link>
        )}
      </div>
    </section>
  );
}
