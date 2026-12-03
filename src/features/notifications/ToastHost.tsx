import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AlertSeverity } from '../../data/types';
import { getAlertSeverityMeta } from '../../utils/health';
import { formatLocalTime } from '../../utils/time';
import { useNotifications } from './NotificationProvider';
import { formatAlertValue } from './storage';

function ToastSeverityIcon({ severity }: { severity: AlertSeverity }) {
  const meta = getAlertSeverityMeta(severity);
  switch (severity) {
    case 'critical':
      return <AlertCircle size={16} color={meta.color} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={16} color={meta.color} aria-hidden="true" />;
    case 'info':
    default:
      return <Info size={16} color={meta.color} aria-hidden="true" />;
  }
}

export function ToastHost() {
  const { visibleToasts, overflowToastCount, hasMultipleMachines, dismissToast } =
    useNotifications();

  if (visibleToasts.length === 0) {
    return null;
  }

  return (
    <div className="toast-host" aria-label="Live notifications">
      {visibleToasts.map((toast) => {
        const meta = getAlertSeverityMeta(toast.severity);
        const isCritical = toast.severity === 'critical';
        return (
          <div
            key={toast.key}
            className={`toast-card toast-${toast.severity}`}
            role={isCritical ? 'alert' : 'status'}
            aria-live={isCritical ? 'assertive' : 'polite'}
          >
            <div className="toast-header">
              <span className="toast-severity" style={{ color: meta.color }}>
                <ToastSeverityIcon severity={toast.severity} />
                <span>{meta.label}</span>
              </span>
              <button
                type="button"
                className="toast-dismiss"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.key)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            {hasMultipleMachines && (
              <div className="toast-machine">{toast.machineName}</div>
            )}

            <div className="toast-reason">{toast.reason}</div>

            <div className="toast-footer">
              <span className="toast-meta tabular-nums">
                {toast.value !== null ? `${formatAlertValue(toast.value)} · ` : ''}
                {formatLocalTime(toast.ts)}
              </span>
              <Link
                to="/"
                className="btn toast-view-btn"
                onClick={() => dismissToast(toast.key)}
              >
                View
              </Link>
            </div>
          </div>
        );
      })}

      {overflowToastCount > 0 && (
        <div className="toast-overflow" aria-live="polite">
          +{overflowToastCount} more
        </div>
      )}
    </div>
  );
}
