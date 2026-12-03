import type { AlertSeverity } from '../../data/types';
import { formatAlertValue } from './storage';
import type { BrowserPermissionState } from './types';

export function getBrowserPermissionState(): BrowserPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  switch (Notification.permission) {
    case 'granted':
      return 'allowed';
    case 'denied':
      return 'blocked';
    case 'default':
    default:
      return 'not-asked';
  }
}

/**
 * Requests browser Notification permission. Must only be called from a direct user click.
 */
export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') return 'allowed';
    if (result === 'denied') return 'blocked';
    return 'not-asked';
  } catch {
    return getBrowserPermissionState();
  }
}

export function isTabFocused(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.hidden) return false;
  if (typeof document.hasFocus === 'function') {
    return document.hasFocus();
  }
  return true;
}

export interface BrowserNotificationPayload {
  tag: string;
  severity: AlertSeverity;
  reason: string;
  value: number | null;
  machineName?: string;
  showMachineName?: boolean;
}

/**
 * Shows a native browser notification when permitted and the tab is not currently focused.
 */
export function showBrowserNotification(payload: BrowserNotificationPayload): Notification | null {
  if (getBrowserPermissionState() !== 'allowed') return null;
  if (isTabFocused()) return null;

  const severityLabel =
    payload.severity === 'critical'
      ? 'Critical'
      : payload.severity === 'warning'
        ? 'Warning'
        : 'Info';

  const title = `cogxar: ${severityLabel}`;
  const valueText = payload.value !== null ? ` (${formatAlertValue(payload.value)})` : '';
  const machinePrefix =
    payload.showMachineName && payload.machineName ? `${payload.machineName}: ` : '';
  const body = `${machinePrefix}${payload.reason}${valueText}`;

  try {
    const notification = new Notification(title, {
      body,
      tag: payload.tag,
    });
    notification.onclick = () => {
      if (typeof window !== 'undefined') {
        window.focus();
      }
      notification.close();
    };
    return notification;
  } catch {
    return null;
  }
}
