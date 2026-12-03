import { ArrowLeft, BellRing, Radio } from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import type { BrowserPermissionState, NotificationMinSeverity, StreamConnectionState } from './types';

function formatConnectionLabel(state: StreamConnectionState): string {
  switch (state) {
    case 'connected':
      return 'connected';
    case 'polling':
      return 'using polling';
    case 'reconnecting':
    default:
      return 'reconnecting';
  }
}

function formatPermissionLabel(state: BrowserPermissionState): string {
  switch (state) {
    case 'allowed':
      return 'allowed';
    case 'blocked':
      return 'blocked';
    case 'unsupported':
      return 'unsupported in this browser';
    case 'not-asked':
    default:
      return 'not asked';
  }
}

export function NotificationSettings({ onBack }: { onBack: () => void }) {
  const {
    settings,
    browserPermission,
    connectionState,
    updateSettings,
    enableBrowserNotifications,
  } = useNotifications();

  const handleEnableBrowser = async () => {
    await enableBrowserNotifications();
  };

  return (
    <div className="notif-settings" role="region" aria-label="Notification settings">
      <div className="notif-panel-header">
        <button
          type="button"
          className="btn notif-icon-btn"
          onClick={onBack}
          aria-label="Back to alerts"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back</span>
        </button>
        <span className="notif-panel-title">Notification Settings</span>
      </div>

      <div className="notif-settings-status">
        <Radio size={14} aria-hidden="true" />
        <span>
          Live updates: <strong>{formatConnectionLabel(connectionState)}</strong>
        </span>
      </div>

      <div className="notif-settings-list">
        <label className="notif-setting-row">
          <span>Show in-app toasts</span>
          <input
            type="checkbox"
            checked={settings.toastsEnabled}
            onChange={(e) => updateSettings({ toastsEnabled: e.target.checked })}
          />
        </label>

        <label className="notif-setting-row">
          <span>Browser notifications</span>
          <input
            type="checkbox"
            checked={settings.browserNotificationsEnabled}
            disabled={browserPermission !== 'allowed'}
            onChange={(e) =>
              updateSettings({ browserNotificationsEnabled: e.target.checked })
            }
          />
        </label>

        <div className="notif-permission-box">
          <div className="notif-permission-state">
            Permission: <strong>{formatPermissionLabel(browserPermission)}</strong>
          </div>
          {browserPermission !== 'allowed' && browserPermission !== 'unsupported' && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '6px 10px', fontSize: '0.8125rem' }}
              onClick={() => void handleEnableBrowser()}
            >
              <BellRing size={14} aria-hidden="true" />
              <span>Enable browser notifications</span>
            </button>
          )}
          {browserPermission === 'blocked' && (
            <p className="notif-permission-help">
              Notifications are blocked for this site. Click the lock or site-settings icon in
              your browser&apos;s address bar, allow Notifications, and reload the page.
            </p>
          )}
        </div>

        <label className="notif-setting-row">
          <span>Alert sound</span>
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
          />
        </label>

        <label className="notif-setting-row">
          <span>Minimum severity to notify</span>
          <select
            className="select"
            style={{ minWidth: '115px', padding: '5px 8px', fontSize: '0.8125rem' }}
            value={settings.minSeverity}
            onChange={(e) =>
              updateSettings({ minSeverity: e.target.value as NotificationMinSeverity })
            }
          >
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
        </label>

        <label className="notif-setting-row">
          <span>Notify when the motor goes offline</span>
          <input
            type="checkbox"
            checked={settings.notifyOffline}
            onChange={(e) => updateSettings({ notifyOffline: e.target.checked })}
          />
        </label>
      </div>
    </div>
  );
}
