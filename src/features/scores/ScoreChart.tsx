import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { APP_CONFIG, COLORS } from '../../config/appConfig';
import type { Alert, ScoreRange, ScoreSeriesPoint } from '../../data/types';
import type { ScoreAnnotation } from './scoreAnnotations';

export function formatScoreTick(iso: string, range: ScoreRange): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (range === '1d') {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

interface ScoreChartProps {
  series: ScoreSeriesPoint[];
  range: ScoreRange;
  onRangeChange: (range: ScoreRange) => void;
  alerts: Alert[];
  annotations: ScoreAnnotation[];
}

export interface MethodConfig {
  key: string;
  label: string;
  color: string;
  dash: string;
  defaultVisible: boolean;
}

export const METHOD_CONFIGS: MethodConfig[] = [
  { key: 'anchored_zone', label: 'Anchored Zone', color: '#22C55E', dash: '6 4', defaultVisible: true },
  { key: 'original_linear', label: 'Original Linear', color: '#38BDF8', dash: '0', defaultVisible: true },
  { key: 'exponential', label: 'Exponential Decay', color: '#A855F7', dash: '3 3', defaultVisible: true },
  { key: 'zscore', label: 'Z-Score', color: '#F43F5E', dash: '8 3 2 3', defaultVisible: true },
  { key: 'weighted', label: 'Weighted Multi-Factor', color: '#F59E0B', dash: '0', defaultVisible: true },
  { key: 'runtime_adjusted', label: 'Runtime Adjusted', color: '#06B6D4', dash: '10 4', defaultVisible: true },
];

export function ScoreChart({
  series,
  range,
  onRangeChange,
  alerts,
  annotations,
}: ScoreChartProps) {
  const [visibleMethods, setVisibleMethods] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = { vibration: true };
    METHOD_CONFIGS.forEach((m) => {
      init[m.key] = m.defaultVisible;
    });
    return init;
  });

  const toggleMethod = (key: string) => {
    setVisibleMethods((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Pivot long series data: bucket -> { timestamp, method1: score, method2: score, vibration: vib }
  const chartData = useMemo(() => {
    const map = new Map<string, Record<string, any>>();

    for (const pt of series) {
      let entry = map.get(pt.bucket);
      if (!entry) {
        entry = {
          bucket: pt.bucket,
          timeMs: new Date(pt.bucket).getTime(),
          formattedTime: formatScoreTick(pt.bucket, range),
        };
        map.set(pt.bucket, entry);
      }
      entry[pt.method] = pt.score;
    }

    return Array.from(map.values()).sort((a, b) => a.timeMs - b.timeMs);
  }, [series, range]);

  // Max vibration for right y-axis scaling
  const maxVib = useMemo(() => {
    let m = 3.0;
    for (const d of chartData) {
      if (typeof d.vibration === 'number' && d.vibration > m) {
        m = d.vibration;
      }
    }
    return Math.ceil(m * 1.2 * 10) / 10;
  }, [chartData]);

  // Last data point to attach direct end-of-line labels
  const lastPoint = chartData.length > 0 ? chartData[chartData.length - 1] : null;

  return (
    <div className="score-chart-card">
      <div className="chart-header-row">
        <div className="chart-title-group">
          <h3>Method Comparison Trend</h3>
          <span className="chart-subtitle">
            Scores 0–100 (left axis), Raw vibration {APP_CONFIG.VIB_UNIT} (right axis). Gaps indicate motor stopped.
          </span>
        </div>

        <div className="chart-controls">
          <div className="range-selector" role="group" aria-label="Select time range">
            {(['1d', '7d', '30d'] as ScoreRange[]).map((r) => (
              <button
                key={r}
                type="button"
                className={`range-btn ${range === r ? 'active' : ''}`}
                onClick={() => onRangeChange(r)}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Series Toggle Buttons */}
      <div className="chart-toggles-bar" role="toolbar" aria-label="Toggle score methods">
        {METHOD_CONFIGS.map((cfg) => {
          const isVisible = Boolean(visibleMethods[cfg.key]);
          return (
            <button
              key={cfg.key}
              type="button"
              className={`method-toggle-btn ${isVisible ? 'active' : 'inactive'}`}
              onClick={() => toggleMethod(cfg.key)}
              aria-pressed={isVisible}
            >
              <span
                className="legend-line-indicator"
                style={{
                  backgroundColor: cfg.color,
                  borderColor: cfg.color,
                  borderTopStyle: cfg.dash !== '0' ? 'dashed' : 'solid',
                }}
              />
              <span className="toggle-label">{cfg.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          className={`method-toggle-btn ${visibleMethods.vibration ? 'active' : 'inactive'}`}
          onClick={() => toggleMethod('vibration')}
          aria-pressed={visibleMethods.vibration}
        >
          <span
            className="legend-line-indicator"
            style={{ backgroundColor: '#64748B' }}
          />
          <span className="toggle-label">Raw Vibration</span>
        </button>
      </div>

      {/* Recharts Composed Chart */}
      <div className="chart-canvas-container" style={{ width: '100%', height: 420 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{ top: 20, right: 70, left: 10, bottom: 25 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#1E314B" vertical={false} />

            <XAxis
              dataKey="formattedTime"
              stroke="#64748B"
              tick={{ fill: '#94A3B8', fontSize: 11 }}
              minTickGap={40}
            />

            {/* Left Y-Axis: Health Score 0 to 100 */}
            <YAxis
              yAxisId="score"
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              stroke="#64748B"
              tick={{ fill: '#94A3B8', fontSize: 11 }}
              label={{
                value: 'Health Score (0-100)',
                angle: -90,
                position: 'insideLeft',
                fill: '#94A3B8',
                fontSize: 11,
                offset: 0,
              }}
            />

            {/* Right Y-Axis: Raw Vibration in mm/s */}
            <YAxis
              yAxisId="vib"
              orientation="right"
              domain={[0, maxVib]}
              stroke="#64748B"
              tick={{ fill: '#94A3B8', fontSize: 11 }}
              label={{
                value: `Vibration (${APP_CONFIG.VIB_UNIT})`,
                angle: 90,
                position: 'insideRight',
                fill: '#94A3B8',
                fontSize: 11,
                offset: 10,
              }}
            />

            {/* Score method lines */}
            {METHOD_CONFIGS.map((cfg) =>
              visibleMethods[cfg.key] ? (
                <Line
                  key={cfg.key}
                  yAxisId="score"
                  type="monotone"
                  dataKey={cfg.key}
                  name={cfg.label}
                  stroke={cfg.color}
                  strokeWidth={2}
                  strokeDasharray={cfg.dash !== '0' ? cfg.dash : undefined}
                  dot={false}
                  connectNulls={false}
                  activeDot={{ r: 4 }}
                />
              ) : null,
            )}

            {/* Raw vibration line */}
            {visibleMethods.vibration && (
              <Line
                yAxisId="vib"
                type="monotone"
                dataKey="vibration"
                name="Vibration"
                stroke="#64748B"
                strokeWidth={1.2}
                dot={false}
                connectNulls={false}
                activeDot={{ r: 3 }}
              />
            )}

            {/* Alert Markers */}
            {alerts.map((al) => {
              const alertTimeStr = formatScoreTick(al.ts, range);
              return (
                <ReferenceLine
                  key={`alert_${al.id}`}
                  yAxisId="score"
                  x={alertTimeStr}
                  stroke={al.severity === 'critical' ? COLORS.red : COLORS.amber}
                  strokeDasharray="3 3"
                  label={{
                    value: `Alert: ${al.severity}`,
                    fill: al.severity === 'critical' ? COLORS.red : COLORS.amber,
                    fontSize: 10,
                    position: 'top',
                  }}
                />
              );
            })}

            {/* Annotations shaded bands */}
            {annotations.map((ann) => {
              const startStr = formatScoreTick(ann.startIso, range);
              const endStr = formatScoreTick(ann.endIso, range);
              return (
                <ReferenceArea
                  key={`ann_${ann.id}`}
                  yAxisId="score"
                  x1={startStr}
                  x2={endStr}
                  fill="#38BDF8"
                  fillOpacity={0.12}
                  stroke="#38BDF8"
                  strokeOpacity={0.4}
                  label={{
                    value: ann.label,
                    fill: '#38BDF8',
                    fontSize: 10,
                    position: 'insideTop',
                  }}
                />
              );
            })}

            <Tooltip
              contentStyle={{
                backgroundColor: '#111C2E',
                borderColor: '#1E314B',
                borderRadius: '6px',
                fontSize: '12px',
                color: '#F1F5F9',
              }}
              formatter={(val: any, name: any) => {
                if (val === null || val === undefined) return ['Not Running', name];
                if (name === 'Vibration') return [`${Number(val).toFixed(3)} ${APP_CONFIG.VIB_UNIT}`, name];
                return [`${val} pts`, name];
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* End-of-line Direct Value Callouts */}
      {lastPoint && (
        <div className="direct-labels-row">
          <span className="direct-labels-title">Current values:</span>
          {METHOD_CONFIGS.map((cfg) => {
            if (!visibleMethods[cfg.key]) return null;
            const val = lastPoint[cfg.key];
            return (
              <span key={cfg.key} className="direct-label-tag" style={{ borderLeftColor: cfg.color }}>
                {cfg.label}: <strong>{val !== null && val !== undefined ? `${val}` : '—'}</strong>
              </span>
            );
          })}
          {visibleMethods.vibration && (
            <span className="direct-label-tag" style={{ borderLeftColor: '#64748B' }}>
              Vib: <strong>{lastPoint.vibration !== null && lastPoint.vibration !== undefined ? `${lastPoint.vibration} ${APP_CONFIG.VIB_UNIT}` : '—'}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
