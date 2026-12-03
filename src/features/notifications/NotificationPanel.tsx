import { AlertCircle, AlertTriangle, CheckCheck, Info, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AlertSeverity } from '../../data/types';
import { getAlertSeverityMeta } from '../../utils/health';
import { formatLocalDateTime, formatRelativeAge } from '../../utils/time';
import { useNotifications } from './NotificationProvider';
import { NotificationSettings } from './NotificationSettings';
import { formatAlertValue } from './storage';

function SeverityIcon({ severity }: { severity: AlertSeverity }) {
  const meta = getAlertSeverityMeta(severity);
  switch (severity) {
    case 'critical':
      return <AlertCircle size={15} color={meta.color} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={15} color={meta.color} aria-hidden="true" />;
    case 'info':
    default:
      return <Info size={15} color={meta.color} aria-hidden="true" />;
  }
}

export function NotificationPanel({ onClose }: { onClose: () => void }) {
  const {
    items,
    unreadCount,
    catchUpUnreadCount,
    hasMultipleMachines,
    isItemUnread,
    markAllAsSeen,
    markItemAsSeen,
  } = useNotifications();

  const [showSettings, setShowSettings] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    panelRef.current?.focus();
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="notif-panel card"
      role="dialog"
      aria-label="Notifications"
      tabIndex={-1}
    >
      {showSettings ? (
        <NotificationSettings onBack={() => setShowSettings(false)} />
      ) : (
        <>
          <div className="notif-panel-header">
            <span className="notif-panel-title">Alerts (Last 7 Days)</span>
            <div className="notif-panel-actions">
              <button
                type="button"
                className="btn notif-icon-btn"
                onClick={markAllAsSeen}
                disabled={unreadCount === 0}
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>Mark all as seen</span>
              </button>
              <button
                type="button"
                className="btn notif-icon-btn"
                onClick={() => setShowSettings(true)}
                aria-label="Settings"
              >
                <Settings size={14} aria-hidden="true" />
                <span>Settings</span>
              </button>
            </div>
          </div>

          {catchUpUnreadCount > 0 && (
            <div className="notif-catchup-banner">
              {catchUpUnreadCount} new {catchUpUnreadCount === 1 ? 'alert' : 'alerts'} since
              your last visit
            </div>
          )}

          {items.length === 0 ? (
            <div className="notif-empty">No alerts</div>
          ) : (
            <ul className="notif-list">
              {items.map((item) => {
                const unread = isItemUnread(item);
                const meta = getAlertSeverityMeta(item.severity);
                const ageSeconds = Math.max(
                  0,
                  Math.round((nowMs - new Date(item.ts).getTime()) / 1000),
                );
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={`notif-item ${unread ? 'unread' : ''}`}
                      onClick={() => markItemAsSeen(item)}
                    >
                      <div className="notif-item-top">
                        <span
                          className="notif-severity"
                          style={{ color: meta.color }}
                        >
                          <SeverityIcon severity={item.severity} />
                          <span>{meta.label}</span>
                        </span>
                        <div className="notif-item-badges">
                          {item.sessionOnly && (
                            <span className="notif-session-badge">session only</span>
                          )}
                          {unread && (
                            <span className="notif-unread-dot" aria-label="Unread" />
                          )}
                        </div>
                      </div>

                      {hasMultipleMachines && (
                        <div className="notif-machine-name">{item.machineName}</div>
                      )}

                      <div className="notif-reason">{item.reason}</div>

                      <div className="notif-meta">
                        <span className="tabular-nums">
                          {item.value !== null ? formatAlertValue(item.value) : 'Status event'}
                        </span>
                        <span>
                          {formatLocalDateTime(item.ts)} ({formatRelativeAge(ageSeconds)})
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
