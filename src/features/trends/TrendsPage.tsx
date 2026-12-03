import { AlertCircle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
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
import { repository } from '../../data';
import type { DailyRuntime, TagSummaryRow, TimeRange, TrendPoint } from '../../data/types';
import { useSelectedMachine } from '../../state/SelectedMachineContext';
import { formatChartAxisTick, formatDayLabel, formatLocalDateTime } from '../../utils/time';
import { TagStepChart } from './TagStepChart';
import { TagSummaryBarChart } from './TagSummaryBarChart';

const RANGES: { value: TimeRange; label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
];

interface ChartRow extends TrendPoint {
  tsMs: number;
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: ChartRow;
  warnLimit: number;
}

function WarningThresholdDot({ cx, cy, payload, warnLimit }: CustomDotProps) {
  if (cx === undefined || cy === undefined || !payload) return null;
  if (payload.avg_vib <= warnLimit) return null;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={3.5}
      fill={COLORS.red}
      stroke={COLORS.bgCard}
      strokeWidth={1}
    />
  );
}

/**
 * Historical trend analysis with 1h/1d/7d Recharts visualization and 7-day runtime bars.
 */
export function TrendsPage() {
  const {
    selectedMachineId,
    selectedMachine,
    loading: machinesLoading,
    error: machinesError,
    reloadMachines,
  } = useSelectedMachine();

  const [range, setRange] = useState<TimeRange>('1d');
  const [showNormalBand, setShowNormalBand] = useState(true);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [dailyRuntime, setDailyRuntime] = useState<DailyRuntime[]>([]);
  const [tagSummary, setTagSummary] = useState<TagSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeMachineRef = useRef<string | null>(selectedMachineId);
  activeMachineRef.current = selectedMachineId;

  const loadTrends = useCallback(async () => {
    if (!selectedMachineId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const [trendRows, runtimeRows, tagSummaryRows] = await Promise.all([
        repository.getTrend(selectedMachineId, range, null, { signal: controller.signal }),
        repository.getRuntimeDaily(selectedMachineId, 7, { signal: controller.signal }),
        repository.getTagSummary(selectedMachineId, range, { signal: controller.signal }),
      ]);

      if (controller.signal.aborted || activeMachineRef.current !== selectedMachineId) {
        return;
      }

      setTrend(trendRows);
      setDailyRuntime(runtimeRows);
      setTagSummary(tagSummaryRows);
      setLoading(false);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
      if (activeMachineRef.current !== selectedMachineId) return;
      setError(err instanceof Error ? err.message : 'Failed to load trend data.');
      setLoading(false);
    }
  }, [selectedMachineId, range]);

  useEffect(() => {
    void loadTrends();
    return () => abortRef.current?.abort();
  }, [loadTrends]);

  const chartData = useMemo<ChartRow[]>(
    () =>
      trend.map((pt) => ({
        ...pt,
        tsMs: new Date(pt.bucket).getTime(),
      })),
    [trend],
  );

  // Pick 4-5 evenly spaced x-axis ticks for clean readability
  const xTicks = useMemo(() => {
    if (chartData.length <= 5) return chartData.map((d) => d.bucket);
    const desired = 5;
    const ticks: string[] = [];
    for (let i = 0; i < desired; i++) {
      const idx = Math.round((i / (desired - 1)) * (chartData.length - 1));
      ticks.push(chartData[idx].bucket);
    }
    return Array.from(new Set(ticks));
  }, [chartData]);

  const summary = useMemo(() => {
    if (trend.length === 0) return null;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const pt of trend) {
      if (pt.avg_vib < min) min = pt.avg_vib;
      if (pt.max_vib > max) max = pt.max_vib;
      sum += pt.avg_vib;
    }
    return {
      min,
      avg: sum / trend.length,
      max,
    };
  }, [trend]);

  const dailyBars = useMemo(
    () =>
      dailyRuntime.map((d) => ({
        day: d.day,
        label: formatDayLabel(d.day),
        hours: Number((d.run_seconds / 3600).toFixed(2)),
      })),
    [dailyRuntime],
  );

  if (machinesLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="card skeleton" style={{ height: '84px' }} />
        <div className="card skeleton" style={{ height: '360px' }} />
      </div>
    );
  }

  if (machinesError) {
    return (
      <div className="card" role="alert">
        <p style={{ margin: '0 0 12px', color: 'var(--red)' }}>{machinesError}</p>
        <button type="button" className="btn" onClick={() => void reloadMachines()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!selectedMachine) {
    return (
      <div className="card">
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>No machines available.</p>
      </div>
    );
  }

  const hasBaselineBand =
    selectedMachine.baseline_mean !== null &&
    selectedMachine.baseline_std !== null &&
    selectedMachine.baseline_std > 0;
  const bandLow = hasBaselineBand
    ? Math.max(0, selectedMachine.baseline_mean! - 3 * selectedMachine.baseline_std!)
    : 0;
  const bandHigh = hasBaselineBand
    ? selectedMachine.baseline_mean! + 3 * selectedMachine.baseline_std!
    : 0;

  const maxY = Math.max(
    selectedMachine.alarm_limit * 1.15,
    summary ? summary.max * 1.1 : 0,
    bandHigh * 1.1,
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Controls bar */}
      <div
        className="card"
        style={{
          padding: '14px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginRight: '4px' }}>
            Range:
          </span>
          {RANGES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`btn ${range === opt.value ? 'btn-primary' : ''}`}
              onClick={() => setRange(opt.value)}
              aria-pressed={range === opt.value}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          {hasBaselineBand && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.875rem',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={showNormalBand}
                onChange={(e) => setShowNormalBand(e.target.checked)}
              />
              <span>Show normal band</span>
            </label>
          )}

          <button
            type="button"
            className="btn"
            onClick={() => void loadTrends()}
            disabled={loading}
            aria-label="Refresh trends"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{loading ? 'Loading…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="card" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <AlertCircle size={18} color={COLORS.red} aria-hidden="true" />
            <strong>Unable to load trends</strong>
          </div>
          <p style={{ margin: '0 0 12px', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            {error}
          </p>
          <button type="button" className="btn" onClick={() => void loadTrends()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !error && (
        <>
          <div className="grid-summary-3">
            <div className="card skeleton" style={{ height: '82px' }} />
            <div className="card skeleton" style={{ height: '82px' }} />
            <div className="card skeleton" style={{ height: '82px' }} />
          </div>
          <div className="card skeleton" style={{ height: '360px' }} />
        </>
      )}

      {/* Content */}
      {!loading && !error && (
        <>
          {summary && (
            <div className="grid-summary-3">
              {[
                { label: 'Minimum (bucket avg)', val: summary.min },
                { label: 'Average', val: summary.avg },
                { label: 'Peak (bucket max)', val: summary.max },
              ].map((stat) => (
                <div key={stat.label} className="card" style={{ padding: '14px 18px' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {stat.label}
                  </div>
                  <div
                    className="tabular-nums"
                    style={{ fontSize: '1.375rem', fontWeight: 700, marginTop: '4px' }}
                  >
                    {stat.val.toFixed(2)}{' '}
                    <span style={{ fontSize: '0.875rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                      {APP_CONFIG.VIB_UNIT}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Vibration trend chart */}
          <section className="card" aria-labelledby="trend-chart-title">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
                marginBottom: '16px',
              }}
            >
              <h2
                id="trend-chart-title"
                style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}
              >
                Vibration Trend ({APP_CONFIG.VIB_UNIT})
              </h2>
              <div style={{ display: 'flex', gap: '14px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                <span style={{ color: COLORS.accent }}>— Avg</span>
                <span style={{ color: COLORS.textMuted }}>— Peak</span>
                <span style={{ color: COLORS.amber }}>-- Warn ({selectedMachine.warn_limit})</span>
                <span style={{ color: COLORS.red }}>-- Alarm ({selectedMachine.alarm_limit})</span>
              </div>
            </div>

            {chartData.length === 0 ? (
              <div
                className="panel"
                style={{
                  padding: '48px 16px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: '0.875rem',
                }}
              >
                No readings yet for this machine in the selected range.
              </div>
            ) : (
              <div style={{ width: '100%', height: '320px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 12, right: 18, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid stroke={COLORS.border} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="bucket"
                      ticks={xTicks}
                      tickFormatter={(val) => formatChartAxisTick(String(val), range)}
                      stroke={COLORS.textMuted}
                      tick={{ fill: COLORS.textSecondary, fontSize: 12 }}
                    />
                    <YAxis
                      domain={[0, Number(maxY.toFixed(1))]}
                      tickCount={5}
                      tickFormatter={(val) => Number(val).toFixed(1)}
                      stroke={COLORS.textMuted}
                      tick={{ fill: COLORS.textSecondary, fontSize: 12 }}
                      width={42}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: COLORS.bgPanel,
                        border: `1px solid ${COLORS.border}`,
                        borderRadius: '8px',
                        color: COLORS.textPrimary,
                        fontSize: '0.8125rem',
                      }}
                      labelFormatter={(label) => formatLocalDateTime(String(label))}
                      formatter={(val: number, name: string) => [
                        `${Number(val).toFixed(3)} ${APP_CONFIG.VIB_UNIT}`,
                        name === 'avg_vib' ? 'Average' : 'Peak',
                      ]}
                    />

                    {showNormalBand && hasBaselineBand && (
                      <ReferenceArea
                        y1={bandLow}
                        y2={bandHigh}
                        fill={COLORS.green}
                        fillOpacity={0.1}
                        ifOverflow="extendDomain"
                      />
                    )}

                    <ReferenceLine
                      y={selectedMachine.warn_limit}
                      stroke={COLORS.amber}
                      strokeDasharray="5 4"
                      label={{
                        value: `Warn ${selectedMachine.warn_limit}`,
                        position: 'insideTopRight',
                        fill: COLORS.amber,
                        fontSize: 11,
                      }}
                    />

                    <ReferenceLine
                      y={selectedMachine.alarm_limit}
                      stroke={COLORS.red}
                      strokeDasharray="5 4"
                      label={{
                        value: `Alarm ${selectedMachine.alarm_limit}`,
                        position: 'insideTopRight',
                        fill: COLORS.red,
                        fontSize: 11,
                      }}
                    />

                    <Line
                      type="monotone"
                      dataKey="max_vib"
                      stroke={COLORS.textMuted}
                      strokeWidth={1.25}
                      strokeOpacity={0.55}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="avg_vib"
                      stroke={COLORS.accent}
                      strokeWidth={2}
                      dot={(props) => (
                        <WarningThresholdDot
                          key={props.index}
                          cx={props.cx}
                          cy={props.cy}
                          payload={props.payload as ChartRow}
                          warnLimit={selectedMachine.warn_limit}
                        />
                      )}
                      activeDot={{ r: 4, fill: COLORS.accent }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Daily runtime bar chart */}
          <section className="card" aria-labelledby="daily-runtime-title">
            <h2
              id="daily-runtime-title"
              style={{ margin: '0 0 16px', fontSize: '1rem', fontWeight: 600 }}
            >
              Daily Run Hours (Last 7 Days)
            </h2>

            {dailyBars.length === 0 ? (
              <div
                className="panel"
                style={{
                  padding: '32px 16px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: '0.875rem',
                }}
              >
                No runtime data available.
              </div>
            ) : (
              <div style={{ width: '100%', height: '220px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyBars} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={COLORS.border} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke={COLORS.textMuted}
                      tick={{ fill: COLORS.textSecondary, fontSize: 12 }}
                    />
                    <YAxis
                      domain={[0, 24]}
                      tickCount={5}
                      tickFormatter={(val) => `${Number(val).toFixed(0)}h`}
                      stroke={COLORS.textMuted}
                      tick={{ fill: COLORS.textSecondary, fontSize: 12 }}
                      width={38}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: COLORS.bgPanel,
                        border: `1px solid ${COLORS.border}`,
                        borderRadius: '8px',
                        color: COLORS.textPrimary,
                        fontSize: '0.8125rem',
                      }}
                      formatter={(val: number) => [`${Number(val).toFixed(2)} h`, 'Runtime']}
                    />
                    <Bar
                      dataKey="hours"
                      fill={COLORS.green}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Analog Physical AI Tag Step Chart */}
          <TagStepChart trend={trend} range={range} />

          {/* Tag Time Distribution Horizontal Bar Chart */}
          <TagSummaryBarChart summary={tagSummary} range={range} />
        </>
      )}
    </div>
  );
}
