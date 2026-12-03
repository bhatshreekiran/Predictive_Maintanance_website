import { APP_CONFIG } from '../../config/appConfig';
import type { VibrationRepository } from '../../data/repository';
import type { Alert, AlertStreamStatus, Machine } from '../../data/types';
import type { StreamConnectionState } from './types';

export interface AlertStreamCallbacks {
  onCatchUpAlerts: (alerts: Alert[]) => void;
  onLiveAlert: (alert: Alert) => void;
  onConnectionStateChange: (state: StreamConnectionState) => void;
}

export interface AlertStreamOptions {
  pollIntervalMs?: number;
}

/**
 * Coordinates multi-machine alert catch-up, live Realtime subscriptions,
 * automatic 10-second polling fallback when Realtime is not connected,
 * and alert deduplication by alert id.
 */
export class AlertStreamManager {
  private readonly repo: VibrationRepository;
  private readonly callbacks: AlertStreamCallbacks;
  private readonly pollIntervalMs: number;

  private readonly seenAlertIds = new Set<number>();
  private readonly machineStatuses = new Map<string, AlertStreamStatus>();
  private readonly latestTsByMachine = new Map<string, string>();
  private readonly unsubscribers: Array<() => void> = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeMachines: Machine[] = [];
  private disposed = false;

  constructor(
    repo: VibrationRepository,
    callbacks: AlertStreamCallbacks,
    options: AlertStreamOptions = {},
  ) {
    this.repo = repo;
    this.callbacks = callbacks;
    this.pollIntervalMs = options.pollIntervalMs ?? APP_CONFIG.POLL_INTERVAL_MS;
  }

  async start(machines: Machine[], catchUpSinceIso: string): Promise<void> {
    this.stop();
    this.disposed = false;
    this.activeMachines = machines;

    if (machines.length === 0) {
      this.callbacks.onConnectionStateChange('connected');
      return;
    }

    // 1. Catch-up fetch per machine (newest first from RPC; deduped by id)
    const catchUpResults = await Promise.all(
      machines.map(async (m) => {
        try {
          const rows = await this.repo.getAlertsSince(m.id, catchUpSinceIso, 100);
          return rows;
        } catch {
          return [] as Alert[];
        }
      }),
    );

    if (this.disposed) return;

    const catchUpAlerts: Alert[] = [];
    for (const rows of catchUpResults) {
      for (const alert of rows) {
        if (!this.seenAlertIds.has(alert.id)) {
          this.seenAlertIds.add(alert.id);
          this.trackLatestTs(alert);
          catchUpAlerts.push(alert);
        }
      }
    }

    if (catchUpAlerts.length > 0) {
      this.callbacks.onCatchUpAlerts(catchUpAlerts);
    }

    // Initialize fallback watermark for machines with no catch-up alerts
    for (const m of machines) {
      if (!this.latestTsByMachine.has(m.id)) {
        this.latestTsByMachine.set(m.id, catchUpSinceIso);
      }
    }

    // 2. Subscribe to live Realtime alerts for every machine
    for (const m of machines) {
      this.machineStatuses.set(m.id, 'reconnecting');
      const unsub = this.repo.subscribeAlerts(
        m.id,
        (alert) => {
          if (this.disposed || this.seenAlertIds.has(alert.id)) return;
          this.seenAlertIds.add(alert.id);
          this.trackLatestTs(alert);
          this.callbacks.onLiveAlert(alert);
        },
        (status) => {
          if (this.disposed) return;
          this.machineStatuses.set(m.id, status);
          this.syncConnectionAndFallback();
        },
      );
      this.unsubscribers.push(unsub);
    }

    this.syncConnectionAndFallback();
  }

  stop(): void {
    this.disposed = true;
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.machineStatuses.clear();
    this.stopFallbackPolling();
  }

  private trackLatestTs(alert: Alert): void {
    const prev = this.latestTsByMachine.get(alert.machine_id);
    if (!prev || alert.ts > prev) {
      this.latestTsByMachine.set(alert.machine_id, alert.ts);
    }
  }

  private computeConnectionState(): StreamConnectionState {
    if (this.activeMachines.length === 0) return 'connected';
    const statuses = Array.from(this.machineStatuses.values());
    if (statuses.some((s) => s === 'failed')) {
      return 'polling';
    }
    if (statuses.every((s) => s === 'connected')) {
      return 'connected';
    }
    return 'reconnecting';
  }

  private syncConnectionAndFallback(): void {
    const state = this.computeConnectionState();
    this.callbacks.onConnectionStateChange(state);

    if (state === 'connected') {
      this.stopFallbackPolling();
    } else {
      this.startFallbackPolling();
    }
  }

  private startFallbackPolling(): void {
    if (this.disposed || this.pollTimer !== null) return;
    this.pollTimer = setInterval(() => {
      void this.pollNow();
    }, this.pollIntervalMs);
  }

  private stopFallbackPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollNow(): Promise<void> {
    if (this.disposed || this.activeMachines.length === 0) return;

    await Promise.all(
      this.activeMachines.map(async (m) => {
        const sinceIso =
          this.latestTsByMachine.get(m.id) ??
          new Date(Date.now() - APP_CONFIG.POLL_INTERVAL_MS * 2).toISOString();
        try {
          const rows = await this.repo.getAlertsSince(m.id, sinceIso, 100);
          if (this.disposed) return;
          for (const alert of [...rows].reverse()) {
            if (!this.seenAlertIds.has(alert.id)) {
              this.seenAlertIds.add(alert.id);
              this.trackLatestTs(alert);
              this.callbacks.onLiveAlert(alert);
            }
          }
        } catch {
          // Keep polling on transient errors
        }
      }),
    );
  }
}
