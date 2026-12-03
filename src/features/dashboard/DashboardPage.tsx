import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  PauseCircle,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG, COLORS, SHOW_SCORE_LAB } from '../../config/appConfig';
import { BANNER_MESSAGES, buildStatusMessage } from '../../config/messages';
import { repository } from '../../data';
import type {
  Alert,
  MachineStatus,
  RuntimeSummary,
  TimelineInterval,
} from '../../data/types';
import { useSelectedMachine } from '../../state/SelectedMachineContext';
import { getAlertSeverityMeta, getRunStateMeta } from '../../utils/health';
import {
  formatDuration,
  formatLocalDateTime,
  formatLocalTime,
  formatRelativeAge,
} from '../../utils/time';
import { HealthSemicircleGauge } from './HealthSemicircleGauge';
import { RunTimelineStrip } from './RunTimelineStrip';
import { TagStatusCard } from './TagStatusCard';
import { VibrationGaugeBar } from './VibrationGaugeBar';

type ConnectionState = 'connected' | 'reconnecting' | 'unreachable';

interface DashboardSnapshot {
  machineId: string;
  status: MachineStatus;
  runtime: RuntimeSummary | null;
  timeline: TimelineInterval[];
  alerts: Alert[];
  fetchedAtMs: number;
}

function DashboardSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} aria-busy="true">
      <div className="card skeleton" style={{ height: '74px' }} />
      <div className="grid-dashboard-top">
        <div className="card skeleton" style={{ height: '185px' }} />
        <div className="card skeleton" style={{ height: '185px' }} />
        <div className="card skeleton" style={{ height: '185px' }} />
        <div className="card skeleton" style={{ height: '185px' }} />
      </div>
      <div className="grid-dashboard-mid">
        <div className="card skeleton" style={{ height: '210px' }} />
        <div className="card skeleton" style={{ height: '210px' }} />
      </div>
    </div>
  );
}

/**
 * Live motor monitoring Dashboard with visibility-aware 10 s polling,
 * request cancellation, stale-machine guards, and prioritized status banners.
 */
export function DashboardPage() {
  const {
    selectedMachineId,
    selectedMachine,
    loading: machinesLoading,
    error: machinesError,
    reloadMachines,
  } = useSelectedMachine();

  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [configuredScore, setConfiguredScore] = useState<number | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connected');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeMachineRef = useRef<string | null>(selectedMachineId);
  const abortRef = useRef<AbortController | null>(null);
  const consecutiveFailuresRef = useRef(0);
  const requestSeqRef = useRef(0);

  activeMachineRef.current = selectedMachineId;

  const fetchDashboard = useCallback(async (machineId: string, isInitial: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    if (isInitial) {
      setInitialLoading(true);
      setFatalError(null);
    }

    try {
      const [status, runtime, timeline, alerts] = await Promise.all([
        repository.getMachineStatus(machineId, { signal: controller.signal }),
        repository.getRuntime(machineId, { signal: controller.signal }),
        repository.getRunTimeline(machineId, 24, { signal: controller.signal }),
        repository.getAlerts(machineId, '7d', 5, { signal: controller.signal }),
      ]);

      // Ignore responses if aborted, superseded, or machine changed mid-flight
      if (
        controller.signal.aborted ||
        seq !== requestSeqRef.current ||
        activeMachineRef.current !== machineId
      ) {
        return;
      }

      consecutiveFailuresRef.current = 0;
      setConnectionState('connected');
      setFatalError(null);

      if (status) {
        setSnapshot({
          machineId,
          status,
          runtime,
          timeline,
          alerts,
          fetchedAtMs: Date.now(),
        });
      }
      setInitialLoading(false);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      if (seq !== requestSeqRef.current || activeMachineRef.current !== machineId) {
        return;
      }

      consecutiveFailuresRef.current += 1;
      const msg = err instanceof Error ? err.message : 'Unable to reach monitoring server.';
      setConnectionState(consecutiveFailuresRef.current >= 2 ? 'unreachable' : 'reconnecting');

      // Keep last known snapshot for this machine if a poll fails
      setSnapshot((prev) => {
        if (!prev || prev.machineId !== machineId) {
          setFatalError(msg);
        }
        return prev;
      });
      setInitialLoading(false);
    }
  }, []);

  // Reset snapshot on machine switch & manage visibility-aware 10 s polling
  useEffect(() => {
    if (!selectedMachineId) {
      setInitialLoading(false);
      return;
    }

    setSnapshot((prev) => (prev?.machineId === selectedMachineId ? prev : null));
    consecutiveFailuresRef.current = 0;
    setConnectionState('connected');

    let timerId: number | null = null;

    const stopPolling = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (document.visibilityState !== 'visible') return;
      timerId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void fetchDashboard(selectedMachineId, false);
        }
      }, APP_CONFIG.POLL_INTERVAL_MS);
    };

    if (document.visibilityState === 'visible') {
      void fetchDashboard(selectedMachineId, true);
      startPolling();
    } else {
      void fetchDashboard(selectedMachineId, true);
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchDashboard(selectedMachineId, false);
        startPolling();
      } else {
        stopPolling();
        abortRef.current?.abort();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopPolling();
      abortRef.current?.abort();
    };
  }, [selectedMachineId, fetchDashboard]);

  // Lightweight 1 s ticker for relative freshness display
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Separate 60s polling for health score methods (avoids extra DB load on 10s vibration polling)
  useEffect(() => {
    if (!selectedMachineId) {
      setConfiguredScore(null);
      return;
    }

    let isMounted = true;
    const fetchScore = async () => {
      try {
        const rows = await repository.getScores(selectedMachineId);
        if (!isMounted) return;
        const targetMethod = APP_CONFIG.DEFAULT_SCORE_METHOD;
        const match = rows.find((r) => r.method === targetMethod);
        if (match && typeof match.score === 'number') {
          setConfiguredScore(match.score);
        }
      } catch (err) {
        // Fall back gracefully to existing status.health_score without disturbing user
        console.warn('Failed to refresh configured score method, falling back to base score:', err);
      }
    };

    void fetchScore();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchScore();
      }
    }, APP_CONFIG.SCORE_POLL_INTERVAL_MS);

    return () => {
      isMounted = false;
      window.clearInterval(interval);
    };
  }, [selectedMachineId]);

  if (machinesLoading) {
    return <DashboardSkeleton />;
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

  if (!selectedMachineId || !selectedMachine) {
    return (
      <div className="card">
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
          No machines configured yet.
        </p>
      </div>
    );
  }

  if (initialLoading && !snapshot) {
    return <DashboardSkeleton />;
  }

  if (fatalError && !snapshot) {
    return (
      <div className="card" role="alert">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <AlertCircle size={18} color={COLORS.red} aria-hidden="true" />
          <strong>Unable to load motor status</strong>
        </div>
        <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          {fatalError}
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => void fetchDashboard(selectedMachineId, true)}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!snapshot || !snapshot.status.latest) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '40px 20px' }}>
        <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>
          No readings yet for this machine.
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => void fetchDashboard(selectedMachineId, true)}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>
    );
  }

  const { status, runtime, timeline, alerts, fetchedAtMs } = snapshot;
  const latest = snapshot.status.latest;
  const runMeta = getRunStateMeta(status.status);
  const secondsSinceFetch = Math.max(0, Math.round((nowMs - fetchedAtMs) / 1000));
  const dataAgeSeconds = status.data_age_seconds;
  const isStale =
    dataAgeSeconds !== null && dataAgeSeconds > APP_CONFIG.STALE_AFTER_SECONDS;

  // Priority alert banner (only ONE banner shown at a time):
  // 1) server unreachable, 2) device offline, 3) stale data
  let topBanner: { severity: 'error' | 'warning'; text: string } | null = null;
  if (connectionState !== 'connected') {
    topBanner = {
      severity: 'error',
      text: BANNER_MESSAGES.serverUnreachable,
    };
  } else if (status.status === 'offline') {
    topBanner = {
      severity: 'error',
      text: BANNER_MESSAGES.deviceOffline(formatDuration(dataAgeSeconds)),
    };
  } else if (isStale) {
    topBanner = {
      severity: 'warning',
      text: BANNER_MESSAGES.staleData(formatDuration(dataAgeSeconds)),
    };
  }

  const StatusIcon =
    status.status === 'running'
      ? CheckCircle2
      : status.status === 'offline'
        ? WifiOff
        : PauseCircle;

  const connColor =
    connectionState === 'connected'
      ? COLORS.green
      : connectionState === 'reconnecting'
        ? COLORS.amber
        : COLORS.red;

  const connLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'reconnecting'
        ? 'Reconnecting'
        : 'Server unreachable';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Freshness + Connection indicator row */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
          fontSize: '0.8125rem',
          color: 'var(--text-secondary)',
        }}
      >
        <div>
          <strong style={{ color: 'var(--text-primary)', fontSize: '1rem' }}>
            {status.machine.name}
          </strong>
          {status.machine.rated_power_kw !== null && (
            <span style={{ marginLeft: '10px', color: 'var(--text-muted)' }}>
              {status.machine.rated_power_kw} kW
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <span className="tabular-nums">
            Last updated {formatRelativeAge(secondsSinceFetch)} (
            {formatLocalDateTime(latest.ts)})
          </span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: connColor,
              fontWeight: 500,
            }}
          >
            {connectionState === 'connected' ? (
              <Wifi size={15} aria-hidden="true" />
            ) : (
              <WifiOff size={15} aria-hidden="true" />
            )}
            <span>{connLabel}</span>
          </span>
        </div>
      </div>

      {/* Single prioritized banner */}
      {topBanner && (
        <div
          role="alert"
          className="card"
          style={{
            padding: '12px 16px',
            borderColor: topBanner.severity === 'error' ? COLORS.red : COLORS.amber,
            backgroundColor:
              topBanner.severity === 'error'
                ? 'rgba(239, 68, 68, 0.1)'
                : 'rgba(245, 158, 11, 0.1)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.875rem',
          }}
        >
          <AlertTriangle
            size={18}
            color={topBanner.severity === 'error' ? COLORS.red : COLORS.amber}
            aria-hidden="true"
          />
          <span>{topBanner.text}</span>
        </div>
      )}

      {/* Primary Status Banner */}
      <section
        className="card"
        aria-label="Motor operating status"
        style={{
          borderColor: runMeta.color,
          backgroundColor: runMeta.bgTint,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          padding: '16px 20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <StatusIcon size={24} color={runMeta.color} aria-hidden="true" />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '1.125rem', fontWeight: 700, color: runMeta.color }}>
                {runMeta.label}
              </span>
              {status.status_since && (
                <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  since {formatLocalTime(status.status_since)}
                </span>
              )}
            </div>
            {status.status === 'running' && status.running_for_seconds !== null && (
              <div
                className="tabular-nums"
                style={{ fontSize: '0.875rem', color: 'var(--text-primary)', marginTop: '2px' }}
              >
                Running for {formatDuration(status.running_for_seconds)}
              </div>
            )}
          </div>
        </div>

        <div
          className="tabular-nums"
          style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}
        >
          Latest sample: {latest.vib_rms.toFixed(3)} {APP_CONFIG.VIB_UNIT}
        </div>
      </section>

      {/* Top 4 cards: Vibration, Analog AI Tag, Health, Plain-language diagnostic */}
      <div className="grid-dashboard-top">
        <VibrationGaugeBar
          machine={status.machine}
          value={status.representative_value}
          zone={status.zone}
          isLastKnown={status.is_last_known}
        />

        <TagStatusCard
          tag={status.tag ?? null}
          isStoppedOrOffline={status.status !== 'running' || status.is_last_known}
        />

        <HealthSemicircleGauge
          score={configuredScore ?? status.health_score}
          zone={status.zone}
          methodName={APP_CONFIG.DEFAULT_SCORE_METHOD}
          isLastKnown={status.is_last_known}
          isStopped={status.status !== 'running'}
          showScoresLink={SHOW_SCORE_LAB}
        />

        <section
          className="card"
          aria-labelledby="insight-title"
          style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
        >
          <div>
            <h2
              id="insight-title"
              style={{
                margin: '0 0 12px',
                fontSize: '0.875rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
              }}
            >
              Condition Summary
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: '1rem',
                fontWeight: 500,
                lineHeight: 1.5,
                color: 'var(--text-primary)',
              }}
            >
              {buildStatusMessage(status)}
            </p>
          </div>

          <div
            className="panel tabular-nums"
            style={{
              marginTop: '16px',
              padding: '10px 12px',
              fontSize: '0.8125rem',
              color: 'var(--text-secondary)',
              display: 'flex',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <span>7-day trend slope</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              {status.trend_per_day !== null
                ? `${status.trend_per_day >= 0 ? '+' : ''}${status.trend_per_day.toFixed(3)} ${APP_CONFIG.VIB_UNIT}/day`
                : 'Insufficient data'}
            </span>
          </div>
        </section>
      </div>

      {/* 24h Run/Stop Timeline */}
      <RunTimelineStrip intervals={timeline} />

      {/* Bottom 2 columns: Runtime summary + Latest alerts */}
      <div className="grid-dashboard-mid">
        <section className="card" aria-labelledby="runtime-title">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
            }}
          >
            <h2
              id="runtime-title"
              style={{
                margin: 0,
                fontSize: '0.875rem',
                fontWeight: 500,
                color: 'var(--text-secondary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Clock size={15} aria-hidden="true" />
              <span>Motor Runtime</span>
            </h2>

            {runtime && (
              <span
                className="tabular-nums"
                style={{ fontSize: '0.8125rem', color: 'var(--accent)', fontWeight: 600 }}
              >
                24 h availability: {runtime.availability_24h_pct.toFixed(1)}%
              </span>
            )}
          </div>

          {runtime ? (
            <div className="grid-runtime-stats">
              {[
                { label: 'Today', value: formatDuration(runtime.today_s) },
                { label: 'Last 24 hours', value: formatDuration(runtime.last_24h_s) },
                { label: 'Last 7 days', value: formatDuration(runtime.last_7d_s) },
                { label: 'Last 30 days', value: formatDuration(runtime.last_30d_s) },
              ].map((stat) => (
                <div key={stat.label} className="panel" style={{ padding: '12px 14px' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {stat.label}
                  </div>
                  <div
                    className="tabular-nums"
                    style={{ fontSize: '1.125rem', fontWeight: 600, marginTop: '4px' }}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.875rem' }}>
              Runtime summary unavailable.
            </p>
          )}
        </section>

        <section className="card" aria-labelledby="latest-alerts-title">
          <h2
            id="latest-alerts-title"
            style={{
              margin: '0 0 14px',
              fontSize: '0.875rem',
              fontWeight: 500,
              color: 'var(--text-secondary)',
            }}
          >
            Latest Alerts
          </h2>

          {alerts.length === 0 ? (
            <div
              className="panel"
              style={{
                padding: '24px 16px',
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: '0.875rem',
              }}
            >
              No alerts
            </div>
          ) : (
            <ul
              style={{
                listStyle: 'none',
                margin: 0,
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {alerts.slice(0, 5).map((alert) => {
                const sev = getAlertSeverityMeta(alert.severity);
                const SevIcon =
                  alert.severity === 'critical'
                    ? AlertCircle
                    : alert.severity === 'warning'
                      ? AlertTriangle
                      : Info;
                return (
                  <li
                    key={alert.id}
                    className="panel"
                    style={{
                      padding: '10px 12px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <SevIcon size={16} color={sev.color} aria-label={sev.label} />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '0.875rem',
                            fontWeight: 500,
                            color: 'var(--text-primary)',
                          }}
                        >
                          {alert.reason}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          <span style={{ color: sev.color, fontWeight: 600 }}>{sev.label}</span>
                          {' · '}
                          <span className="tabular-nums">{formatLocalDateTime(alert.ts)}</span>
                        </div>
                      </div>
                    </div>

                    {alert.value !== null && (
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          color: sev.color,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {alert.value.toFixed(2)} {APP_CONFIG.VIB_UNIT}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
