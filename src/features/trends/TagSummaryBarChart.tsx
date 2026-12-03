import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { labelFor, toBits, toHex } from '../../config/tagLabels';
import type { TagSummaryRow, TimeRange } from '../../data/types';
import { formatDuration } from '../../utils/time';

interface TagSummaryBarChartProps {
  summary: TagSummaryRow[];
  range: TimeRange;
}

const BAR_COLORS = [
  '#38BDF8',
  '#06B6D4',
  '#22C55E',
  '#10B981',
  '#F59E0B',
  '#F97316',
  '#A855F7',
  '#EC4899',
  '#6366F1',
  '#14B8A6',
];

export function TagSummaryBarChart({ summary, range }: TagSummaryBarChartProps) {
  const chartData = useMemo(() => {
    return summary.map((s, idx) => ({
      ...s,
      displayName: `Tag ${s.tag} (${toBits(s.tag)})`,
      label: labelFor(s.tag),
      color: BAR_COLORS[idx % BAR_COLORS.length],
      durationStr: formatDuration(s.seconds),
    }));
  }, [summary]);

  return (
    <div className="card" style={{ marginTop: '16px' }}>
      <div style={{ marginBottom: '14px' }}>
        <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
          Time Spent in Each Tag
        </h2>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Operational duration and percentage distribution per tag over {range}
        </span>
      </div>

      {chartData.length === 0 ? (
        <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
          No tag distribution data available for this range.
        </div>
      ) : (
        <div style={{ width: '100%', height: Math.max(180, chartData.length * 42) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              layout="vertical"
              margin={{ top: 10, right: 80, left: 20, bottom: 10 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1E314B" horizontal={false} />

              <XAxis
                type="number"
                domain={[0, 100]}
                stroke="#64748B"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                tickFormatter={(v) => `${v}%`}
              />

              <YAxis
                type="category"
                dataKey="displayName"
                stroke="#64748B"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                width={120}
              />

              <Tooltip
                contentStyle={{
                  backgroundColor: '#111C2E',
                  borderColor: '#1E314B',
                  borderRadius: '6px',
                  fontSize: '12px',
                  color: '#F1F5F9',
                }}
                formatter={(val: any, _name: any, item: any) => {
                  const p = item.payload;
                  return [
                    `${val}% (${p.durationStr}, ${p.samples.toLocaleString()} samples)`,
                    `${p.label} [Hex: ${toHex(p.tag)}]`,
                  ];
                }}
              />

              <Bar dataKey="pct" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
