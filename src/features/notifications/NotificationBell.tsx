import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NotificationPanel } from './NotificationPanel';
import { useNotifications } from './NotificationProvider';
import { formatUnreadBadge } from './storage';

export function NotificationBell() {
  const { unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const handleClose = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const badge = formatUnreadBadge(unreadCount);
  const accessibleLabel =
    unreadCount === 0
      ? 'No unread alerts'
      : unreadCount === 1
        ? '1 unread alert'
        : `${unreadCount} unread alerts`;

  return (
    <div ref={containerRef} className="notif-bell-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="btn notif-bell-btn"
        aria-label={accessibleLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={16} aria-hidden="true" />
        {badge && (
          <span className="notif-badge tabular-nums" aria-hidden="true">
            {badge}
          </span>
        )}
      </button>

      {open && <NotificationPanel onClose={handleClose} />}
    </div>
  );
}
