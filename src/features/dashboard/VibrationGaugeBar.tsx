import { APP_CONFIG, COLORS } from '../../config/appConfig';
import type { Machine, VibrationZone } from '../../data/types';
import { getZoneColor, getZoneLabel } from '../../utils/health';

interface VibrationGaugeBarProps {
  machine: Machine;
  value: number | null;
  zone: VibrationZone;
  isLastKnown: boolean;
}

/**
 * Displays the representative vibration value along a 3-zone horizontal scale
 * (normal / warning / alarm) with a baseline reference tick.
 */
export function VibrationGaugeBar({
  machine,
  value,
  zone,
  isLastKnown,
}: VibrationGaugeBarProps) {
  const maxScale = Math.max(machine.alarm_limit * 1.3, value ?? 0, 5);
  const warnPct = (machine.warn_limit / maxScale) * 100;
  const alarmPct = (machine.alarm_limit / maxScale) * 100;
  const valuePct =
    value !== null ? Math.min(99, Math.max(1, (value / maxScale) * 100)) : null;
  const baselinePct =
    machine.baseline_mean !== null
      ? Math.min(98, Math.max(2, (machine.baseline_mean / maxScale) * 100))
      : null;

  const zoneColor = getZoneColor(zone);

  return (
    <section className="card" aria-labelledby="vib-card-title">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '8px',
          marginBottom: '12px',
        }}
      >
        <div>
          <h2
            id="vib-card-title"
            style={{
              margin: 0,
              fontSize: '0.875rem',
              fontWeight: 500,
              color: 'var(--text-secondary)',
            }}
          >
            Vibration Level
          </h2>
          {isLastKnown && (
            <span
              style={{
                display: 'inline-block',
                marginTop: '4px',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
              }}
            >
              Last value while running
            </span>
          )}
        </div>

        <span
          style={{
            fontSize: '0.75rem',
            fontWeight: 600,
            color: zoneColor,
            border: `1px solid ${zoneColor}`,
            borderRadius: '6px',
            padding: '2px 8px',
          }}
        >
          {getZoneLabel(zone)}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '20px' }}>
        <span
          className="tabular-nums"
          style={{
            fontSize: '2.125rem',
            fontWeight: 700,
            lineHeight: 1.1,
            color: 'var(--text-primary)',
          }}
        >
          {value !== null ? value.toFixed(2) : '—'}
        </span>
        <span style={{ fontSize: '0.9375rem', color: 'var(--text-secondary)' }}>
          {APP_CONFIG.VIB_UNIT}
        </span>
      </div>

      {/* Horizontal zone bar */}
      <div style={{ position: 'relative', paddingTop: '10px', paddingBottom: '22px' }}>
        <div
          role="img"
          aria-label={`Vibration bar: ${value !== null ? value.toFixed(2) : 'no data'} ${APP_CONFIG.VIB_UNIT}, warning at ${machine.warn_limit}, alarm at ${machine.alarm_limit}`}
          style={{
            position: 'relative',
            height: '12px',
            borderRadius: '6px',
            overflow: 'hidden',
            display: 'flex',
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ width: `${warnPct}%`, backgroundColor: COLORS.green, opacity: 0.78 }} />
          <div
            style={{
              width: `${Math.max(0, alarmPct - warnPct)}%`,
              backgroundColor: COLORS.amber,
              opacity: 0.85,
            }}
          />
          <div
            style={{
              width: `${Math.max(0, 100 - alarmPct)}%`,
              backgroundColor: COLORS.red,
              opacity: 0.85,
            }}
          />
        </div>

        {/* Baseline tick */}
        {baselinePct !== null && (
          <div
            style={{
              position: 'absolute',
              left: `${baselinePct}%`,
              top: '7px',
              transform: 'translateX(-50%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              pointerEvents: 'none',
            }}
            title={`Baseline: ${machine.baseline_mean?.toFixed(2)} ${APP_CONFIG.VIB_UNIT}`}
          >
            <div
              style={{
                width: '2px',
                height: '18px',
                backgroundColor: COLORS.accent,
              }}
            />
          </div>
        )}

        {/* Current value marker */}
        {valuePct !== null && (
          <div
            style={{
              position: 'absolute',
              left: `${valuePct}%`,
              top: '4px',
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: '4px',
                height: '24px',
                borderRadius: '2px',
                backgroundColor: COLORS.textPrimary,
                border: `1px solid ${COLORS.bgBase}`,
              }}
            />
          </div>
        )}

        {/* Scale labels */}
        <div
          className="tabular-nums"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: '10px',
            fontSize: '0.75rem',
            color: 'var(--text-muted)',
          }}
        >
          <span>0</span>
          {machine.baseline_mean !== null && (
            <span style={{ color: 'var(--accent)' }}>
              Base {machine.baseline_mean.toFixed(2)}
            </span>
          )}
          <span>Warn {machine.warn_limit}</span>
          <span>Alarm {machine.alarm_limit}</span>
        </div>
      </div>
    </section>
  );
}
