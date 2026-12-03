import { useState } from 'react';
import { COLORS } from '../../config/appConfig';
import type { TimelineInterval } from '../../data/types';
import { getRunStateMeta } from '../../utils/health';
import { formatDuration, formatLocalDateTime, formatLocalTime } from '../../utils/time';

interface RunTimelineStripProps {
  intervals: TimelineInterval[];
}

/**
 * 24-hour horizontal run/stop/offline timeline strip with hover/tap interval inspection.
 */
export function RunTimelineStrip({ intervals }: RunTimelineStripProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (intervals.length === 0) {
    return (
      <section className="card" aria-labelledby="timeline-title">
        <h2
          id="timeline-title"
          style={{
            margin: '0 0 10px',
            fontSize: '0.875rem',
            fontWeight: 500,
            color: 'var(--text-secondary)',
          }}
        >
          24-Hour Run / Stop Timeline
        </h2>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.875rem' }}>
          No timeline intervals available.
        </p>
      </section>
    );
  }

  const parsed = intervals.map((item) => {
    const startMs = new Date(item.start_ts).getTime();
    const endMs = new Date(item.end_ts).getTime();
    return {
      ...item,
      startMs,
      endMs,
      durationS: Math.max(0, (endMs - startMs) / 1000),
    };
  });

  const minMs = Math.min(...parsed.map((p) => p.startMs));
  const maxMs = Math.max(...parsed.map((p) => p.endMs));
  const totalSpanMs = Math.max(1, maxMs - minMs);

  const selected = selectedIdx !== null ? parsed[selectedIdx] ?? null : null;

  return (
    <section className="card" aria-labelledby="timeline-title">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
        <h2
          id="timeline-title"
          style={{
            margin: 0,
            fontSize: '0.875rem',
            fontWeight: 500,
            color: 'var(--text-secondary)',
          }}
        >
          24-Hour Run / Stop Timeline
        </h2>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '0.75rem' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                backgroundColor: COLORS.green,
                display: 'inline-block',
              }}
              aria-hidden="true"
            />
            <span style={{ color: 'var(--text-secondary)' }}>Running</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                backgroundColor: COLORS.textMuted,
                display: 'inline-block',
              }}
              aria-hidden="true"
            />
            <span style={{ color: 'var(--text-secondary)' }}>Stopped</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '2px',
                border: `1px solid ${COLORS.red}`,
                backgroundColor: 'rgba(239, 68, 68, 0.28)',
                display: 'inline-block',
              }}
              aria-hidden="true"
            />
            <span style={{ color: 'var(--text-secondary)' }}>Offline</span>
          </span>
        </div>
      </div>

      {/* Timeline strip */}
      <div
        role="list"
        aria-label="24-hour machine state intervals"
        style={{
          display: 'flex',
          width: '100%',
          height: '28px',
          borderRadius: '6px',
          overflow: 'hidden',
          border: '1px solid var(--border)',
          backgroundColor: 'var(--bg-base)',
        }}
      >
        {parsed.map((seg, idx) => {
          const widthPct = Math.max(0.4, ((seg.endMs - seg.startMs) / totalSpanMs) * 100);
          const meta = getRunStateMeta(seg.state);
          const isSelected = selectedIdx === idx;

          return (
            <button
              key={`${seg.start_ts}-${idx}`}
              type="button"
              role="listitem"
              onMouseEnter={() => setSelectedIdx(idx)}
              onFocus={() => setSelectedIdx(idx)}
              onClick={() => setSelectedIdx((cur) => (cur === idx ? null : idx))}
              aria-label={`${meta.label} from ${formatLocalTime(seg.start_ts)} to ${formatLocalTime(seg.end_ts)} (${formatDuration(seg.durationS)})`}
              style={{
                width: `${widthPct}%`,
                height: '100%',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                backgroundColor:
                  seg.state === 'running'
                    ? COLORS.green
                    : seg.state === 'stopped'
                      ? COLORS.textMuted
                      : 'rgba(239, 68, 68, 0.25)',
                backgroundImage:
                  seg.state === 'offline'
                    ? 'repeating-linear-gradient(-45deg, rgba(239,68,68,0.65), rgba(239,68,68,0.65) 4px, transparent 4px, transparent 8px)'
                    : 'none',
                opacity: isSelected ? 1 : 0.86,
                outline: isSelected ? `2px solid ${COLORS.textPrimary}` : 'none',
                outlineOffset: '-2px',
              }}
            />
          );
        })}
      </div>

      <div
        className="tabular-nums"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: '8px',
          fontSize: '0.75rem',
          color: 'var(--text-muted)',
        }}
      >
        <span>{formatLocalTime(new Date(minMs).toISOString())}</span>
        <span>{formatLocalTime(new Date(minMs + totalSpanMs / 2).toISOString())}</span>
        <span>{formatLocalTime(new Date(maxMs).toISOString())}</span>
      </div>

      <div
        className="panel"
        style={{
          marginTop: '12px',
          padding: '10px 12px',
          fontSize: '0.8125rem',
          color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
          minHeight: '40px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        {selected ? (
          <>
            <span>
              <strong style={{ color: getRunStateMeta(selected.state).color }}>
                {getRunStateMeta(selected.state).label}
              </strong>{' '}
              — {formatDuration(selected.durationS)}
            </span>
            <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {formatLocalDateTime(selected.start_ts)} → {formatLocalDateTime(selected.end_ts)}
            </span>
          </>
        ) : (
          <span>Hover or tap any segment to inspect interval start, end, and duration.</span>
        )}
      </div>
    </section>
  );
}
