/**
 * Formats a UTC ISO timestamp into browser local date + time (e.g., "Nov 11, 17:45").
 */
export function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Formats a UTC ISO timestamp into browser local HH:mm (with date if not today).
 */
export function formatLocalTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';

  const now = new Date(nowMs);
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Formats an axis timestamp for Trends charts: HH:mm for 1h/1d, short date for 7d.
 */
export function formatChartAxisTick(iso: string, range: '1h' | '1d' | '7d'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (range === '7d') {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/**
 * Formats a duration in seconds into human-readable form (e.g., "5 h 12 min", "42 s", "2 d 3 h").
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '—';
  }
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) {
    return `${s} s`;
  }
  const totalMinutes = Math.floor(s / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} d ${remHours} h` : `${days} d`;
}

/**
 * Formats a relative age in seconds (e.g., "4 s ago", "3 min ago", "2 h ago").
 */
export function formatRelativeAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return 'never';
  }
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s ago`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

/**
 * Formats a Date into yyyyMMdd_HHmm in local time for Excel export filenames.
 */
export function formatFilenameTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_` +
    `${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

/**
 * Formats a YYYY-MM-DD local date string into a short readable label (e.g., "Nov 11").
 */
export function formatDayLabel(dayIso: string): string {
  const parts = dayIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dayIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(d);
}
