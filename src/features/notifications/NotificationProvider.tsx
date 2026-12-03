import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { APP_CONFIG } from '../../config/appConfig';
import { repository } from '../../data';
import type { Alert, MachineRunState } from '../../data/types';
import { useSelectedMachine } from '../../state/SelectedMachineContext';
import { AlertStreamManager } from './alertStream';
import {
  getBrowserPermissionState,
  requestBrowserNotificationPermission,
  showBrowserNotification,
} from './notificationService';
import { evaluateStatusTransition } from './offlineTracker';
import { playAlertBeep } from './sound';
import {
  alertToNotificationItem,
  collapseToasts,
  dedupeAndSortNotifications,
  formatTabTitle,
  isItemUnread,
  loadLastSeenTimestamp,
  loadNotificationSettings,
  matchesMinSeverity,
  saveLastSeenTimestamp,
  saveNotificationSettings,
} from './storage';
import type {
  BrowserPermissionState,
  NotificationItem,
  NotificationSettingsState,
  StreamConnectionState,
  ToastItem,
} from './types';

interface NotificationContextValue {
  items: NotificationItem[];
  unreadCount: number;
  catchUpUnreadCount: number;
  visibleToasts: ToastItem[];
  overflowToastCount: number;
  connectionState: StreamConnectionState;
  settings: NotificationSettingsState;
  browserPermission: BrowserPermissionState;
  hasMultipleMachines: boolean;
  isItemUnread: (item: NotificationItem) => boolean;
  markAllAsSeen: () => void;
  markItemAsSeen: (item: NotificationItem) => void;
  dismissToast: (key: string) => void;
  updateSettings: (patch: Partial<NotificationSettingsState>) => void;
  enableBrowserNotifications: () => Promise<BrowserPermissionState>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { machines } = useSelectedMachine();
  const userId = user?.id ?? 'anonymous';

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lastSeenIso, setLastSeenIso] = useState<string>(() =>
    loadLastSeenTimestamp(userId),
  );
  const [individuallySeenKeys, setIndividuallySeenKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [catchUpKeys, setCatchUpKeys] = useState<Set<string>>(() => new Set());
  const [connectionState, setConnectionState] =
    useState<StreamConnectionState>('reconnecting');
  const [settings, setSettings] = useState<NotificationSettingsState>(() =>
    loadNotificationSettings(),
  );
  const [browserPermission, setBrowserPermission] = useState<BrowserPermissionState>(() =>
    getBrowserPermissionState(),
  );

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const machinesRef = useRef(machines);
  machinesRef.current = machines;

  const prevStatusRef = useRef<Map<string, MachineRunState>>(new Map());
  const localSeqRef = useRef(1);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const machineNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of machines) {
      map.set(m.id, m.name);
    }
    return map;
  }, [machines]);

  const machineNameMapRef = useRef(machineNameMap);
  machineNameMapRef.current = machineNameMap;

  // Reload per-user last-seen timestamp when user changes
  useEffect(() => {
    setLastSeenIso(loadLastSeenTimestamp(userId));
    setIndividuallySeenKeys(new Set());
    setCatchUpKeys(new Set());
  }, [userId]);

  const scheduleToastAutoDismiss = useCallback((toast: ToastItem) => {
    if (toast.severity === 'critical') return;
    const existing = toastTimersRef.current.get(toast.key);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      toastTimersRef.current.delete(toast.key);
      setToasts((prev) => prev.filter((t) => t.key !== toast.key));
    }, 10_000);
    toastTimersRef.current.set(toast.key, timer);
  }, []);

  const dismissToast = useCallback((key: string) => {
    const timer = toastTimersRef.current.get(key);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(key);
    }
    setToasts((prev) => prev.filter((t) => t.key !== key));
  }, []);

  const enqueueToast = useCallback(
    (toast: ToastItem) => {
      setToasts((prev) => {
        if (prev.some((t) => t.key === toast.key)) return prev;
        return [toast, ...prev];
      });
      scheduleToastAutoDismiss(toast);
    },
    [scheduleToastAutoDismiss],
  );

  // Cleanup toast timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const handleLiveAlert = useCallback(
    (alert: Alert) => {
      const machineName =
        machineNameMapRef.current.get(alert.machine_id) ?? alert.machine_id;
      const item = alertToNotificationItem(alert, machineName);

      setItems((prev) => dedupeAndSortNotifications([item, ...prev]));

      const currentSettings = settingsRef.current;
      if (!matchesMinSeverity(alert.severity, currentSettings.minSeverity)) {
        return;
      }

      if (currentSettings.toastsEnabled) {
        enqueueToast({
          key: item.key,
          alertId: alert.id,
          machineId: alert.machine_id,
          machineName,
          ts: alert.ts,
          severity: alert.severity,
          reason: alert.reason,
          value: alert.value,
        });
      }

      if (currentSettings.soundEnabled) {
        playAlertBeep(alert.severity);
      }

      if (currentSettings.browserNotificationsEnabled) {
        showBrowserNotification({
          tag: String(alert.id),
          severity: alert.severity,
          reason: alert.reason,
          value: alert.value,
          machineName,
          showMachineName: machinesRef.current.length > 1,
        });
      }
    },
    [enqueueToast],
  );

  // Start alert stream + 7d history load when machines or user change
  useEffect(() => {
    if (machines.length === 0) {
      setConnectionState('connected');
      return;
    }

    let cancelled = false;
    const catchUpSince = loadLastSeenTimestamp(userId);

    // Load recent 7-day history for the panel without triggering toasts
    void Promise.all(
      machines.map(async (m) => {
        try {
          const rows = await repository.getAlerts(m.id, '7d', 100);
          return rows.map((a) => alertToNotificationItem(a, m.name));
        } catch {
          return [] as NotificationItem[];
        }
      }),
    ).then((groups) => {
      if (cancelled) return;
      const flat = groups.flat();
      if (flat.length > 0) {
        setItems((prev) => dedupeAndSortNotifications([...prev, ...flat]));
      }
    });

    const stream = new AlertStreamManager(repository, {
      onCatchUpAlerts: (alerts) => {
        if (cancelled) return;
        const mapped = alerts.map((a) =>
          alertToNotificationItem(
            a,
            machineNameMapRef.current.get(a.machine_id) ?? a.machine_id,
          ),
        );
        setItems((prev) => dedupeAndSortNotifications([...prev, ...mapped]));
        setCatchUpKeys((prev) => {
          const next = new Set(prev);
          for (const item of mapped) {
            next.add(item.key);
          }
          return next;
        });
      },
      onLiveAlert: (alert) => {
        if (!cancelled) {
          handleLiveAlert(alert);
        }
      },
      onConnectionStateChange: (state) => {
        if (!cancelled) {
          setConnectionState(state);
        }
      },
    });

    void stream.start(machines, catchUpSince);

    return () => {
      cancelled = true;
      stream.stop();
    };
  }, [machines, userId, handleLiveAlert]);

  // Poll machine statuses every 10s across all pages to detect offline/online transitions
  useEffect(() => {
    if (machines.length === 0) return;

    let cancelled = false;

    const pollStatuses = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      await Promise.all(
        machines.map(async (m) => {
          try {
            const status = await repository.getMachineStatus(m.id);
            if (cancelled || !status) return;

            const prevStatus = prevStatusRef.current.get(m.id);
            const seq = localSeqRef.current++;
            const result = evaluateStatusTransition(
              prevStatus,
              status.status,
              m.id,
              m.name,
              new Date().toISOString(),
              seq,
            );
            prevStatusRef.current.set(m.id, result.nextStatus);

            if (result.notification) {
              setItems((prev) =>
                dedupeAndSortNotifications([result.notification!, ...prev]),
              );
            }

            if (result.toast && settingsRef.current.notifyOffline) {
              if (settingsRef.current.toastsEnabled) {
                enqueueToast(result.toast);
              }
              if (settingsRef.current.soundEnabled && result.toast.severity !== 'info') {
                playAlertBeep(result.toast.severity);
              }
            }
          } catch {
            // Ignore transient polling errors
          }
        }),
      );
    };

    void pollStatuses();
    const timer = setInterval(() => {
      void pollStatuses();
    }, APP_CONFIG.POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollStatuses();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [machines, enqueueToast]);

  const checkItemUnread = useCallback(
    (item: NotificationItem) => isItemUnread(item, lastSeenIso, individuallySeenKeys),
    [lastSeenIso, individuallySeenKeys],
  );

  const unreadCount = useMemo(
    () => items.reduce((acc, item) => (checkItemUnread(item) ? acc + 1 : acc), 0),
    [items, checkItemUnread],
  );

  const catchUpUnreadCount = useMemo(
    () =>
      items.reduce(
        (acc, item) =>
          catchUpKeys.has(item.key) && checkItemUnread(item) ? acc + 1 : acc,
        0,
      ),
    [items, catchUpKeys, checkItemUnread],
  );

  // Sync browser tab title with unread count
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = formatTabTitle(unreadCount);
    return () => {
      document.title = APP_CONFIG.APP_NAME;
    };
  }, [unreadCount]);

  const markAllAsSeen = useCallback(() => {
    const nowIso = new Date().toISOString();
    setLastSeenIso(nowIso);
    saveLastSeenTimestamp(userId, nowIso);
    setIndividuallySeenKeys(new Set(items.map((i) => i.key)));
  }, [userId, items]);

  const markItemAsSeen = useCallback((item: NotificationItem) => {
    setIndividuallySeenKeys((prev) => {
      if (prev.has(item.key)) return prev;
      const next = new Set(prev);
      next.add(item.key);
      return next;
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<NotificationSettingsState>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveNotificationSettings(next);
      return next;
    });
  }, []);

  const enableBrowserNotifications = useCallback(async () => {
    const state = await requestBrowserNotificationPermission();
    setBrowserPermission(state);
    if (state === 'allowed') {
      updateSettings({ browserNotificationsEnabled: true });
    }
    return state;
  }, [updateSettings]);

  const { visible: visibleToasts, overflowCount: overflowToastCount } = useMemo(
    () => collapseToasts(toasts),
    [toasts],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      items,
      unreadCount,
      catchUpUnreadCount,
      visibleToasts,
      overflowToastCount,
      connectionState,
      settings,
      browserPermission,
      hasMultipleMachines: machines.length > 1,
      isItemUnread: checkItemUnread,
      markAllAsSeen,
      markItemAsSeen,
      dismissToast,
      updateSettings,
      enableBrowserNotifications,
    }),
    [
      items,
      unreadCount,
      catchUpUnreadCount,
      visibleToasts,
      overflowToastCount,
      connectionState,
      settings,
      browserPermission,
      machines.length,
      checkItemUnread,
      markAllAsSeen,
      markItemAsSeen,
      dismissToast,
      updateSettings,
      enableBrowserNotifications,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}
