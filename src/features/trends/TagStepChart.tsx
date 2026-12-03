import { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { COLORS } from '../../config/appConfig';
import { labelFor, toBits, toHex } from '../../config/tagLabels';
import type { TimeRange, TrendPoint } from '../../data/types';
import { formatChartAxisTick, formatLocalDateTime } from '../../utils/time';

interface TagStepChartProps {
  trend: TrendPoint[];
  range: TimeRange;
}

export function TagStepChart({ trend, range }: TagStepChartProps) {
  const chartData = useMemo(() => {
    return trend.map((p) => ({
      ...p,
      tsMs: new Date(p.bucket).getTime(),
      tag_mode: p.tag_mode !== null && p.tag_mode !== undefined ? p.tag_mode : null,
    }));
  }, [trend]);

  const hasAnyTag = chartData.some((p) => p.tag_mode !== null);

  return (
    <div className="card" style={{ marginTop: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Analog Physical AI Tag Trajectory
          </h2>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Step chart showing modal tag (0–15) per time bucket over {range}
          </span>
        </div>
      </div>

      {!hasAnyTag ? (
        <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
          No tag telemetry recorded in this time range.
        </div>
      ) : (
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 10, right: 24, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E314B" vertical={false} />

              <XAxis
                dataKey="bucket"
                stroke="#64748B"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                tickFormatter={(val) => formatChartAxisTick(val, range)}
                minTickGap={40}
              />

              <YAxis
                domain={[0, 15]}
                ticks={[0, 3, 6, 9, 12, 15]}
                stroke="#64748B"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                tickFormatter={(val) => `Tag ${val}`}
                width={55}
                label={{
                  value: 'Tag (0-15)',
                  angle: -90,
                  position: 'insideLeft',
                  fill: '#94A3B8',
                  fontSize: 11,
                  offset: 10,
                }}
              />

              <Tooltip
                contentStyle={{
                  backgroundColor: '#111C2E',
                  borderColor: '#1E314B',
                  borderRadius: '6px',
                  fontSize: '12px',
                  color: '#F1F5F9',
                }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const item = payload[0].payload;
                  const tagVal = item.tag_mode;
                  return (
                    <div style={{ padding: '4px 6px' }}>
                      <div style={{ fontSize: '0.7rem', color: '#94A3B8', marginBottom: '4px' }}>
                        {formatLocalDateTime(item.bucket)}
                      </div>
                      {tagVal !== null && tagVal !== undefined ? (
                        <>
                          <div>
                            <strong>Tag {tagVal}</strong> ({labelFor(tagVal)})
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#38BDF8', marginTop: '2px' }}>
                            Bits: <code>{toBits(tagVal)}</code> · Hex: <code>{toHex(tagVal)}</code>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#64748B', fontStyle: 'italic', marginTop: '2px' }}>
                            Meaning not yet defined
                          </div>
                        </>
                      ) : (
                        <div style={{ color: '#64748B' }}>No tag active in bucket</div>
                      )}
                    </div>
                  );
                }}
              />

              <Line
                type="stepAfter"
                dataKey="tag_mode"
                name="Tag Mode"
                stroke={COLORS.accent}
                strokeWidth={2}
                dot={false}
                connectNulls={false}
                activeDot={{ r: 4, fill: COLORS.accent }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
