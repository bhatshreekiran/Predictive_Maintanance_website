import type { Alert, AlertSeverity, AlertStreamStatus } from '../../data/types';

export type NotificationMinSeverity = 'warning' | 'critical';

export type StreamConnectionState = 'connected' | 'reconnecting' | 'polling';

export type BrowserPermissionState = 'not-asked' | 'allowed' | 'blocked' | 'unsupported';

export interface NotificationSettingsState {
  toastsEnabled: boolean;
  browserNotificationsEnabled: boolean;
  soundEnabled: boolean;
  minSeverity: NotificationMinSeverity;
  notifyOffline: boolean;
}

export interface NotificationItem {
  /** Unique key across DB alerts (`db:<id>`) and local session events (`local:<id>`) */
  key: string;
  /** Numeric alert id for DB alerts; null for local session events */
  alertId: number | null;
  machineId: string;
  machineName: string;
  ts: string;
  severity: AlertSeverity;
  reason: string;
  value: number | null;
  sessionOnly: boolean;
}

export interface ToastItem {
  key: string;
  alertId: number | null;
  machineId: string;
  machineName: string;
  ts: string;
  severity: AlertSeverity;
  reason: string;
  value: number | null;
}

export interface MachineStreamState {
  machineId: string;
  status: AlertStreamStatus;
  usingPolling: boolean;
}

export type AlertToItemMapper = (alert: Alert, machineName: string) => NotificationItem;
