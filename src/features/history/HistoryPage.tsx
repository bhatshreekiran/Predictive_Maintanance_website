import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG, COLORS } from '../../config/appConfig';
import { labelFor, toBits } from '../../config/tagLabels';
import { repository } from '../../data';
import type { Alert, Reading, TagChangeRow, TimeRange } from '../../data/types';
import { useSelectedMachine } from '../../state/SelectedMachineContext';
import {
  formatExportData,
  type ExportResolution,
} from '../../utils/exportFormatter';
import { getAlertSeverityMeta } from '../../utils/health';
import { formatLocalDateTime } from '../../utils/time';

type HistoryTab = 'readings' | 'alerts' | 'tag_changes';

const RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
];

/**
 * Historical data log with paginated Readings, Alerts table, and ExcelJS (.xlsx) export.
 */
export function HistoryPage() {
  const {
    machines,
    selectedMachine,
    selectedMachineId,
    setSelectedMachineId,
    loading: machinesLoading,
    error: machinesError,
    reloadMachines,
  } = useSelectedMachine();

  const [range, setRange] = useState<TimeRange>('1d');
  const [activeTab, setActiveTab] = useState<HistoryTab>('readings');
  const [resolution, setResolution] = useState<ExportResolution>('1m');

  // Readings pagination state
  const [readings, setReadings] = useState<Reading[]>([]);
  const [visibleCount, setVisibleCount] = useState<number>(APP_CONFIG.HISTORY_PAGE_SIZE);
  const [hasMoreBackend, setHasMoreBackend] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Alerts state
  const [alerts, setAlerts] = useState<Alert[]>([]);

  // Tag changes state
  const [tagChanges, setTagChanges] = useState<TagChangeRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeMachineRef = useRef<string | null>(selectedMachineId);
  activeMachineRef.current = selectedMachineId;

  const loadHistory = useCallback(async () => {
    if (!selectedMachineId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setExportFeedback(null);
    setVisibleCount(APP_CONFIG.HISTORY_PAGE_SIZE);

    try {
      const [firstReadings, alertRows, tagChangeRows] = await Promise.all([
        repository.getReadings(selectedMachineId, range, APP_CONFIG.RPC_PAGE_SIZE, 0, {
          signal: controller.signal,
        }),
        repository.getAlerts(selectedMachineId, range, 500, { signal: controller.signal }),
        repository.getTagChanges(selectedMachineId, range, 200, { signal: controller.signal }),
      ]);

      if (controller.signal.aborted || activeMachineRef.current !== selectedMachineId) {
        return;
      }

      setReadings(firstReadings);
      setHasMoreBackend(firstReadings.length === APP_CONFIG.RPC_PAGE_SIZE);
      setAlerts(alertRows);
      setTagChanges(tagChangeRows);
      setLoading(false);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) return;
      if (activeMachineRef.current !== selectedMachineId) return;
      setError(err instanceof Error ? err.message : 'Failed to load history.');
      setLoading(false);
    }
  }, [selectedMachineId, range]);

  useEffect(() => {
    void loadHistory();
    return () => abortRef.current?.abort();
  }, [loadHistory]);

  const handleShowMore = async () => {
    if (!selectedMachineId) return;
    const nextVisible = visibleCount + APP_CONFIG.HISTORY_PAGE_SIZE;

    if (nextVisible <= readings.length || !hasMoreBackend) {
      setVisibleCount(nextVisible);
      return;
    }

    setLoadingMore(true);
    try {
      const batch = await repository.getReadings(
        selectedMachineId,
        range,
        APP_CONFIG.RPC_PAGE_SIZE,
        readings.length,
      );
      if (activeMachineRef.current !== selectedMachineId) return;
      setReadings((prev) => [...prev, ...batch]);
      setHasMoreBackend(batch.length === APP_CONFIG.RPC_PAGE_SIZE);
      setVisibleCount(nextVisible);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load more readings.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleExport = async () => {
    if (!selectedMachine || !selectedMachineId) return;
    setExporting(true);
    setExportFeedback(null);
    setExportProgress(resolution === 'raw' ? 'Fetching raw readings (0 rows)…' : 'Preparing workbook…');

    try {
      const [{ downloadExcelWorkbook }, exportAlerts, exportTagChanges] = await Promise.all([
        import('./excelExport'),
        repository.getAlerts(selectedMachineId, range, 1000),
        repository.getTagChanges(selectedMachineId, range, 1000),
      ]);

      if (resolution === '1m') {
        const trendPoints = await repository.getTrend(selectedMachineId, range, 60);
        if (trendPoints.length === 0 && exportAlerts.length === 0 && exportTagChanges.length === 0) {
          setExportFeedback({ kind: 'error', text: 'No data available to export.' });
          return;
        }
        const payload = formatExportData({
          machine: selectedMachine,
          range,
          resolution: '1m',
          trendPoints,
          alerts: exportAlerts,
          tagChanges: exportTagChanges,
        });
        await downloadExcelWorkbook(payload);
        setExportFeedback({
          kind: 'success',
          text: `Exported ${payload.readingsRows.length} 1-minute buckets to ${payload.fileName}.`,
        });
        return;
      }

      // Raw 10 s resolution: page through get_readings up to MAX_EXPORT_RAW_ROWS
      const allRaw: Reading[] = [];
      let offset = 0;

      while (true) {
        const batch = await repository.getReadings(
          selectedMachineId,
          range,
          APP_CONFIG.RPC_PAGE_SIZE,
          offset,
        );
        allRaw.push(...batch);
        setExportProgress(`Fetched ${allRaw.length.toLocaleString()} raw rows…`);

        if (allRaw.length > APP_CONFIG.MAX_EXPORT_RAW_ROWS) {
          setExportFeedback({
            kind: 'error',
            text: `Raw export is disabled above ${APP_CONFIG.MAX_EXPORT_RAW_ROWS.toLocaleString()} rows. Switch to 1-minute average or choose a shorter range.`,
          });
          return;
        }

        if (batch.length < APP_CONFIG.RPC_PAGE_SIZE) {
          break;
        }
        offset += batch.length;
      }

      if (allRaw.length === 0 && exportAlerts.length === 0 && exportTagChanges.length === 0) {
        setExportFeedback({ kind: 'error', text: 'No data available to export.' });
        return;
      }

      setExportProgress('Building .xlsx file…');
      const payload = formatExportData({
        machine: selectedMachine,
        range,
        resolution: 'raw',
        readings: allRaw,
        alerts: exportAlerts,
        tagChanges: exportTagChanges,
      });
      await downloadExcelWorkbook(payload);
      setExportFeedback({
        kind: 'success',
        text: `Exported ${payload.readingsRows.length.toLocaleString()} raw readings to ${payload.fileName}.`,
      });
    } catch (err) {
      setExportFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Excel export failed.',
      });
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  if (machinesLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="card skeleton" style={{ height: '76px' }} />
        <div className="card skeleton" style={{ height: '380px' }} />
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

  if (!selectedMachine || !selectedMachineId) {
    return (
      <div className="card">
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>No machines available.</p>
      </div>
    );
  }

  const displayedReadings = readings.slice(0, visibleCount);
  const canShowMore = visibleCount < readings.length || hasMoreBackend;
  const isEmptyAll = !loading && !error && readings.length === 0 && alerts.length === 0 && tagChanges.length === 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Filter & Export toolbar */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {machines.length > 1 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Machine:</span>
              <select
                className="select"
                value={selectedMachineId}
                onChange={(e) => setSelectedMachineId(e.target.value)}
              >
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.id})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Range:</span>
            <select
              className="select"
              aria-label="History time range"
              value={range}
              onChange={(e) => setRange(e.target.value as TimeRange)}
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.875rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Resolution:</span>
            <select
              className="select"
              aria-label="Export resolution"
              value={resolution}
              onChange={(e) => setResolution(e.target.value as ExportResolution)}
              disabled={exporting}
            >
              <option value="1m">1-minute average</option>
              <option value="raw">Raw (10 s)</option>
            </select>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleExport()}
            disabled={loading || exporting || isEmptyAll}
          >
            <Download size={15} aria-hidden="true" />
            <span>{exporting ? 'Exporting…' : 'Export to Excel'}</span>
          </button>
        </div>
      </div>

      {exportProgress && (
        <div
          className="panel"
          role="status"
          aria-live="polite"
          style={{ padding: '10px 14px', fontSize: '0.8125rem', color: 'var(--accent)' }}
        >
          {exportProgress}
        </div>
      )}

      {exportFeedback && (
        <div
          role={exportFeedback.kind === 'error' ? 'alert' : 'status'}
          className="card"
          style={{
            padding: '12px 16px',
            borderColor: exportFeedback.kind === 'error' ? COLORS.red : COLORS.green,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.875rem',
          }}
        >
          {exportFeedback.kind === 'error' ? (
            <AlertCircle size={17} color={COLORS.red} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={17} color={COLORS.green} aria-hidden="true" />
          )}
          <span>{exportFeedback.text}</span>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="card" role="alert">
          <p style={{ margin: '0 0 12px', color: 'var(--red)' }}>{error}</p>
          <button type="button" className="btn" onClick={() => void loadHistory()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Main data card */}
      {!error && (
        <section className="card">
          <div
            role="tablist"
            aria-label="History views"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: '16px',
              borderBottom: '1px solid var(--border)',
              paddingBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'readings'}
                className={`btn ${activeTab === 'readings' ? 'btn-primary' : ''}`}
                onClick={() => setActiveTab('readings')}
              >
                Readings
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'alerts'}
                className={`btn ${activeTab === 'alerts' ? 'btn-primary' : ''}`}
                onClick={() => setActiveTab('alerts')}
              >
                Alerts ({alerts.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tag_changes'}
                className={`btn ${activeTab === 'tag_changes' ? 'btn-primary' : ''}`}
                onClick={() => setActiveTab('tag_changes')}
              >
                Tag changes ({tagChanges.length})
              </button>
            </div>

            <button
              type="button"
              className="btn"
              onClick={() => void loadHistory()}
              disabled={loading}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="skeleton" style={{ height: '36px' }} />
              ))}
            </div>
          ) : activeTab === 'readings' ? (
            readings.length === 0 ? (
              <p style={{ margin: '18px 0', color: 'var(--text-muted)', textAlign: 'center' }}>
                No readings yet for this machine in the selected range.
              </p>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Vibration ({APP_CONFIG.VIB_UNIT})</th>
                        <th>State</th>
                        <th>Tag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedReadings.map((r) => {
                        const isRunning = r.vib_rms >= selectedMachine.run_threshold;
                        return (
                          <tr key={`${r.id}-${r.ts}`}>
                            <td className="tabular-nums">{formatLocalDateTime(r.ts)}</td>
                            <td className="tabular-nums" style={{ fontWeight: 600 }}>
                              {r.vib_rms.toFixed(3)}
                            </td>
                            <td>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  color: isRunning ? COLORS.green : COLORS.textSecondary,
                                  fontWeight: 500,
                                }}
                              >
                                <span
                                  style={{
                                    width: '7px',
                                    height: '7px',
                                    borderRadius: '50%',
                                    backgroundColor: isRunning ? COLORS.green : COLORS.textMuted,
                                    display: 'inline-block',
                                  }}
                                  aria-hidden="true"
                                />
                                {isRunning ? 'Running' : 'Stopped'}
                              </span>
                            </td>
                            <td className="tabular-nums font-mono" style={{ fontSize: '0.8125rem' }}>
                              {r.tag !== null && r.tag !== undefined ? toBits(r.tag) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {canShowMore && (
                  <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleShowMore()}
                      disabled={loadingMore}
                    >
                      {loadingMore ? 'Loading more…' : 'Show more'}
                    </button>
                  </div>
                )}
              </>
            )
          ) : activeTab === 'alerts' ? (
            alerts.length === 0 ? (
              <p style={{ margin: '18px 0', color: 'var(--text-muted)', textAlign: 'center' }}>
                No alerts recorded in the selected range.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Severity</th>
                      <th>Reason</th>
                      <th>Value ({APP_CONFIG.VIB_UNIT})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((a) => {
                      const sev = getAlertSeverityMeta(a.severity);
                      const SevIcon =
                        a.severity === 'critical'
                          ? AlertCircle
                          : a.severity === 'warning'
                            ? AlertTriangle
                            : Info;
                      return (
                        <tr key={a.id}>
                          <td className="tabular-nums">{formatLocalDateTime(a.ts)}</td>
                          <td>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                color: sev.color,
                                fontWeight: 600,
                              }}
                            >
                              <SevIcon size={15} aria-hidden="true" />
                              <span>{sev.label}</span>
                            </span>
                          </td>
                          <td>{a.reason}</td>
                          <td className="tabular-nums">
                            {a.value !== null ? a.value.toFixed(3) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : tagChanges.length === 0 ? (
            <p style={{ margin: '18px 0', color: 'var(--text-muted)', textAlign: 'center' }}>
              No tag transitions recorded in the selected range.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Transition</th>
                    <th>Labels</th>
                  </tr>
                </thead>
                <tbody>
                  {tagChanges.map((tc, idx) => {
                    const fromBits =
                      tc.from_tag !== null && tc.from_tag !== undefined ? toBits(tc.from_tag) : '—';
                    const toBitsStr =
                      tc.to_tag !== null && tc.to_tag !== undefined ? toBits(tc.to_tag) : '—';
                    const fromLabel =
                      tc.from_tag !== null && tc.from_tag !== undefined ? labelFor(tc.from_tag) : 'None';
                    const toLabel =
                      tc.to_tag !== null && tc.to_tag !== undefined ? labelFor(tc.to_tag) : 'None';

                    return (
                      <tr key={`${tc.ts}-${idx}`}>
                        <td className="tabular-nums">{formatLocalDateTime(tc.ts)}</td>
                        <td className="tabular-nums font-mono" style={{ fontWeight: 600 }}>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            Tag {tc.from_tag ?? '—'} ({fromBits})
                          </span>
                          {' → '}
                          <span style={{ color: 'var(--accent)' }}>
                            Tag {tc.to_tag ?? '—'} ({toBitsStr})
                          </span>
                        </td>
                        <td>
                          {fromLabel} → {toLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
