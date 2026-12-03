import { APP_CONFIG } from '../../config/appConfig';
import type { Alert, AlertSeverity } from '../../data/types';
import type {
  NotificationItem,
  NotificationMinSeverity,
  NotificationSettingsState,
  ToastItem,
} from './types';

export const SETTINGS_STORAGE_KEY = 'cogxar_notification_settings';
export const LAST_SEEN_PREFIX = 'cogxar_last_seen_alert_ts_';
export const DEFAULT_CATCHUP_MS = 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_VISIBLE_TOASTS = 3;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettingsState = {
  toastsEnabled: true,
  browserNotificationsEnabled: false,
  soundEnabled: false,
  minSeverity: 'warning',
  notifyOffline: true,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadNotificationSettings(storage?: StorageLike): NotificationSettingsState {
  const store = getSafeStorage(storage);
  if (!store) return { ...DEFAULT_NOTIFICATION_SETTINGS };

  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<NotificationSettingsState>;
    return {
      toastsEnabled:
        typeof parsed.toastsEnabled === 'boolean'
          ? parsed.toastsEnabled
          : DEFAULT_NOTIFICATION_SETTINGS.toastsEnabled,
      browserNotificationsEnabled:
        typeof parsed.browserNotificationsEnabled === 'boolean'
          ? parsed.browserNotificationsEnabled
          : DEFAULT_NOTIFICATION_SETTINGS.browserNotificationsEnabled,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_NOTIFICATION_SETTINGS.soundEnabled,
      minSeverity:
        parsed.minSeverity === 'critical' || parsed.minSeverity === 'warning'
          ? parsed.minSeverity
          : DEFAULT_NOTIFICATION_SETTINGS.minSeverity,
      notifyOffline:
        typeof parsed.notifyOffline === 'boolean'
          ? parsed.notifyOffline
          : DEFAULT_NOTIFICATION_SETTINGS.notifyOffline,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }
}

export function saveNotificationSettings(
  settings: NotificationSettingsState,
  storage?: StorageLike,
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getLastSeenStorageKey(userId: string): string {
  return `${LAST_SEEN_PREFIX}${userId}`;
}

export function loadLastSeenTimestamp(
  userId: string,
  nowMs = Date.now(),
  storage?: StorageLike,
): string {
  const store = getSafeStorage(storage);
  if (store) {
    try {
      const raw = store.getItem(getLastSeenStorageKey(userId));
      if (raw && !Number.isNaN(new Date(raw).getTime())) {
        return raw;
      }
    } catch {
      // Fall through to default
    }
  }
  return new Date(nowMs - DEFAULT_CATCHUP_MS).toISOString();
}

export function saveLastSeenTimestamp(
  userId: string,
  isoTimestamp: string,
  storage?: StorageLike,
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.setItem(getLastSeenStorageKey(userId), isoTimestamp);
  } catch {
    // Ignore storage errors
  }
}

export function matchesMinSeverity(
  severity: AlertSeverity,
  minSeverity: NotificationMinSeverity,
): boolean {
  if (minSeverity === 'critical') {
    return severity === 'critical';
  }
  return severity === 'warning' || severity === 'critical';
}

export function formatUnreadBadge(count: number): string {
  if (count <= 0) return '';
  if (count > 9) return '9+';
  return String(count);
}

export function formatTabTitle(unreadCount: number, appName: string = APP_CONFIG.APP_NAME): string {
  if (unreadCount <= 0) return appName;
  return `(${unreadCount}) ${appName}`;
}

export function formatAlertValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(2)} ${APP_CONFIG.VIB_UNIT}`;
}

export function isItemUnread(
  item: NotificationItem,
  lastSeenIso: string,
  individuallySeenKeys: ReadonlySet<string>,
): boolean {
  if (individuallySeenKeys.has(item.key)) {
    return false;
  }
  const itemMs = new Date(item.ts).getTime();
  const lastSeenMs = new Date(lastSeenIso).getTime();
  if (Number.isNaN(itemMs)) return false;
  if (Number.isNaN(lastSeenMs)) return true;
  return itemMs > lastSeenMs;
}

export function collapseToasts(
  toasts: readonly ToastItem[],
  maxVisible: number = MAX_VISIBLE_TOASTS,
): { visible: ToastItem[]; overflowCount: number } {
  if (toasts.length <= maxVisible) {
    return { visible: [...toasts], overflowCount: 0 };
  }
  return {
    visible: toasts.slice(0, maxVisible),
    overflowCount: toasts.length - maxVisible,
  };
}

export function alertToNotificationItem(alert: Alert, machineName: string): NotificationItem {
  return {
    key: `db:${alert.id}`,
    alertId: alert.id,
    machineId: alert.machine_id,
    machineName,
    ts: alert.ts,
    severity: alert.severity,
    reason: alert.reason,
    value: alert.value,
    sessionOnly: false,
  };
}

export function dedupeAndSortNotifications(
  items: readonly NotificationItem[],
  nowMs = Date.now(),
): NotificationItem[] {
  const map = new Map<string, NotificationItem>();
  const cutoffMs = nowMs - SEVEN_DAYS_MS;

  for (const item of items) {
    const itemMs = new Date(item.ts).getTime();
    if (!Number.isNaN(itemMs) && itemMs < cutoffMs) continue;
    if (!map.has(item.key)) {
      map.set(item.key, item);
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime(),
  );
}
