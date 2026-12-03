import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VibrationRepository } from '../data/repository';
import type { Alert, AlertStreamStatus, Machine } from '../data/types';
import { AlertStreamManager } from '../features/notifications/alertStream';
import { evaluateStatusTransition } from '../features/notifications/offlineTracker';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  alertToNotificationItem,
  collapseToasts,
  dedupeAndSortNotifications,
  formatAlertValue,
  formatTabTitle,
  formatUnreadBadge,
  isItemUnread,
  loadLastSeenTimestamp,
  loadNotificationSettings,
  matchesMinSeverity,
  saveLastSeenTimestamp,
  saveNotificationSettings,
  type StorageLike,
} from '../features/notifications/storage';
import type { ToastItem } from '../features/notifications/types';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
  };
}

const TEST_MACHINE: Machine = {
  id: 'motor-01',
  name: 'Motor 01',
  type: 'motor',
  rated_power_kw: 11,
  warn_limit: 2.8,
  alarm_limit: 4.5,
  run_threshold: 0.5,
  baseline_mean: 1.4,
  baseline_std: 0.08,
  timezone: 'Asia/Kolkata',
};

function makeAlert(id: number, overrides: Partial<Alert> = {}): Alert {
  return {
    id,
    machine_id: 'motor-01',
    ts: '2026-11-12T07:00:00.000Z',
    severity: 'warning',
    reason: 'Vibration above warning limit',
    value: 3.1,
    acknowledged: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('notifications helpers', () => {
  it('dedupes notifications by key and sorts newest first', () => {
    const now = new Date('2026-11-12T08:00:00.000Z').getTime();
    const a1 = alertToNotificationItem(
      makeAlert(1, { ts: '2026-11-12T06:00:00.000Z' }),
      'Motor 01',
    );
    const a1Dup = alertToNotificationItem(
      makeAlert(1, { ts: '2026-11-12T06:00:00.000Z', reason: 'Duplicate' }),
      'Motor 01',
    );
    const a2 = alertToNotificationItem(
      makeAlert(2, { ts: '2026-11-12T07:30:00.000Z' }),
      'Motor 01',
    );
    const tooOld = alertToNotificationItem(
      makeAlert(3, { ts: '2026-11-01T00:00:00.000Z' }),
      'Motor 01',
    );

    const out = dedupeAndSortNotifications([a1, a2, a1Dup, tooOld], now);
    expect(out.map((i) => i.alertId)).toEqual([2, 1]);
  });

  it('filters by minimum severity', () => {
    expect(matchesMinSeverity('info', 'warning')).toBe(false);
    expect(matchesMinSeverity('warning', 'warning')).toBe(true);
    expect(matchesMinSeverity('critical', 'warning')).toBe(true);

    expect(matchesMinSeverity('info', 'critical')).toBe(false);
    expect(matchesMinSeverity('warning', 'critical')).toBe(false);
    expect(matchesMinSeverity('critical', 'critical')).toBe(true);
  });

  it('tracks unread count and mark-as-seen per user', () => {
    const storage = createMemoryStorage();
    const nowMs = new Date('2026-11-12T08:00:00.000Z').getTime();

    // First-ever visit defaults to 24h ago
    const defaultLastSeen = loadLastSeenTimestamp('user-1', nowMs, storage);
    expect(defaultLastSeen).toBe('2026-11-11T08:00:00.000Z');

    const older = alertToNotificationItem(
      makeAlert(1, { ts: '2026-11-11T07:00:00.000Z' }),
      'Motor 01',
    );
    const newer = alertToNotificationItem(
      makeAlert(2, { ts: '2026-11-12T07:00:00.000Z' }),
      'Motor 01',
    );

    const seenSet = new Set<string>();
    expect(isItemUnread(older, defaultLastSeen, seenSet)).toBe(false);
    expect(isItemUnread(newer, defaultLastSeen, seenSet)).toBe(true);

    // Individual click marks item seen
    seenSet.add(newer.key);
    expect(isItemUnread(newer, defaultLastSeen, seenSet)).toBe(false);

    // Mark all as seen persists timestamp for that user
    saveLastSeenTimestamp('user-1', '2026-11-12T08:00:00.000Z', storage);
    expect(loadLastSeenTimestamp('user-1', nowMs, storage)).toBe(
      '2026-11-12T08:00:00.000Z',
    );
    expect(isItemUnread(newer, '2026-11-12T08:00:00.000Z', new Set())).toBe(false);
  });

  it('collapses toasts beyond max 3 into +N more', () => {
    const toasts: ToastItem[] = [1, 2, 3, 4, 5].map((id) => ({
      key: `db:${id}`,
      alertId: id,
      machineId: 'motor-01',
      machineName: 'Motor 01',
      ts: '2026-11-12T07:00:00.000Z',
      severity: 'warning',
      reason: 'Vibration above warning limit',
      value: 3.1,
    }));

    const collapsed = collapseToasts(toasts, 3);
    expect(collapsed.visible).toHaveLength(3);
    expect(collapsed.overflowCount).toBe(2);

    const small = collapseToasts(toasts.slice(0, 2), 3);
    expect(small.visible).toHaveLength(2);
    expect(small.overflowCount).toBe(0);
  });

  it('persists settings in storage and falls back to defaults', () => {
    const storage = createMemoryStorage();
    expect(loadNotificationSettings(storage)).toEqual(DEFAULT_NOTIFICATION_SETTINGS);

    const custom = {
      toastsEnabled: false,
      browserNotificationsEnabled: true,
      soundEnabled: true,
      minSeverity: 'critical' as const,
      notifyOffline: false,
    };
    saveNotificationSettings(custom, storage);
    expect(loadNotificationSettings(storage)).toEqual(custom);
  });

  it('formats unread badge, tab title, and alert value', () => {
    expect(formatUnreadBadge(0)).toBe('');
    expect(formatUnreadBadge(4)).toBe('4');
    expect(formatUnreadBadge(9)).toBe('9');
    expect(formatUnreadBadge(10)).toBe('9+');

    expect(formatTabTitle(0, 'cogxar')).toBe('cogxar');
    expect(formatTabTitle(3, 'cogxar')).toBe('(3) cogxar');

    expect(formatAlertValue(null)).toBe('—');
    expect(formatAlertValue(3.456)).toBe('3.46 mm/s');
  });
});

describe('offline/online transition tracker', () => {
  it('fires once when transitioning to offline and once when back online', () => {
    const t0 = evaluateStatusTransition(
      undefined,
      'running',
      'motor-01',
      'Motor 01',
      '2026-11-12T07:00:00.000Z',
      1,
    );
    expect(t0.event).toBeNull();

    const t1 = evaluateStatusTransition(
      'running',
      'offline',
      'motor-01',
      'Motor 01',
      '2026-11-12T07:02:00.000Z',
      2,
    );
    expect(t1.event).toBe('went-offline');
    expect(t1.notification?.sessionOnly).toBe(true);
    expect(t1.toast?.severity).toBe('warning');
    expect(t1.toast?.reason).toContain('Motor 01');

    // Repeated offline poll does not re-fire
    const t2 = evaluateStatusTransition(
      'offline',
      'offline',
      'motor-01',
      'Motor 01',
      '2026-11-12T07:02:10.000Z',
      3,
    );
    expect(t2.event).toBeNull();

    // Resuming data fires back-online once
    const t3 = evaluateStatusTransition(
      'offline',
      'running',
      'motor-01',
      'Motor 01',
      '2026-11-12T07:03:00.000Z',
      4,
    );
    expect(t3.event).toBe('back-online');
    expect(t3.toast?.severity).toBe('info');
    expect(t3.toast?.reason).toBe('Motor 01 is back online');

    // Subsequent running poll does not re-fire
    const t4 = evaluateStatusTransition(
      'running',
      'running',
      'motor-01',
      'Motor 01',
      '2026-11-12T07:03:10.000Z',
      5,
    );
    expect(t4.event).toBeNull();
  });
});

describe('AlertStreamManager', () => {
  it('delivers catch-up alerts without triggering live callbacks and dedupes live duplicates', async () => {
    const catchUpAlert = makeAlert(10, { ts: '2026-11-12T07:05:00.000Z' });
    const liveAlert = makeAlert(11, { ts: '2026-11-12T07:06:00.000Z' });

    let pushAlert: ((a: Alert) => void) | null = null;
    const repo = {
      getAlertsSince: vi.fn(async () => [catchUpAlert]),
      subscribeAlerts: vi.fn(
        (
          _machineId: string,
          onAlert: (a: Alert) => void,
          onStatus?: (s: AlertStreamStatus) => void,
        ) => {
          pushAlert = onAlert;
          onStatus?.('connected');
          return () => {};
        },
      ),
    } as unknown as VibrationRepository;

    const onCatchUp = vi.fn();
    const onLive = vi.fn();
    const onStatus = vi.fn();

    const stream = new AlertStreamManager(repo, {
      onCatchUpAlerts: onCatchUp,
      onLiveAlert: onLive,
      onConnectionStateChange: onStatus,
    });

    await stream.start([TEST_MACHINE], '2026-11-12T06:00:00.000Z');

    expect(onCatchUp).toHaveBeenCalledTimes(1);
    expect(onCatchUp).toHaveBeenCalledWith([catchUpAlert]);
    expect(onLive).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith('connected');

    // Duplicate of catch-up alert is ignored; new alert fires onLive once
    pushAlert!(catchUpAlert);
    pushAlert!(liveAlert);
    pushAlert!(liveAlert);
    expect(onLive).toHaveBeenCalledTimes(1);
    expect(onLive).toHaveBeenCalledWith(liveAlert);

    stream.stop();
  });

  it('falls back to polling when Realtime fails and switches back when Realtime recovers', async () => {
    vi.useFakeTimers();

    const polledAlert = makeAlert(20, { ts: '2026-11-12T07:10:00.000Z' });
    let emitStatus: ((s: AlertStreamStatus) => void) | null = null;
    let pollCall = 0;

    const repo = {
      getAlertsSince: vi.fn(async () => {
        pollCall += 1;
        return pollCall >= 2 ? [polledAlert] : [];
      }),
      subscribeAlerts: vi.fn(
        (
          _machineId: string,
          _onAlert: (a: Alert) => void,
          onStatus?: (s: AlertStreamStatus) => void,
        ) => {
          emitStatus = onStatus ?? null;
          onStatus?.('failed');
          return () => {};
        },
      ),
    } as unknown as VibrationRepository;

    const onLive = vi.fn();
    const onStatus = vi.fn();
    const stream = new AlertStreamManager(
      repo,
      {
        onCatchUpAlerts: vi.fn(),
        onLiveAlert: onLive,
        onConnectionStateChange: onStatus,
      },
      { pollIntervalMs: 10_000 },
    );

    await stream.start([TEST_MACHINE], '2026-11-12T07:00:00.000Z');
    expect(onStatus).toHaveBeenLastCalledWith('polling');

    // Advance 10s -> polling fallback fetches polledAlert
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onLive).toHaveBeenCalledTimes(1);
    expect(onLive).toHaveBeenCalledWith(polledAlert);

    // Realtime recovers -> stops polling
    emitStatus!('connected');
    expect(onStatus).toHaveBeenLastCalledWith('connected');

    const callsBefore = (repo.getAlertsSince as ReturnType<typeof vi.fn>).mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect((repo.getAlertsSince as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      callsBefore,
    );

    stream.stop();
  });
});
