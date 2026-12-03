/**
 * Central application configuration constants.
 */
export const APP_CONFIG = {
  APP_NAME: 'cogxar',
  /** Vibration measurement unit label (TODO: confirm unit with field team) */
  VIB_UNIT: 'mm/s',
  /** Live dashboard polling interval in milliseconds (10 seconds) */
  POLL_INTERVAL_MS: 10_000,
  /** Seconds without a new reading before data is considered stale / device offline */
  STALE_AFTER_SECONDS: 60,
  /** Maximum readings allowed in a raw 10s Excel export */
  MAX_EXPORT_RAW_ROWS: 100_000,
  /** Initial rows displayed in History Readings table */
  HISTORY_PAGE_SIZE: 15,
  /** Page size fetched from backend RPC per request */
  RPC_PAGE_SIZE: 1000,
  /** Percentage above baseline that triggers an elevated-baseline note */
  BASELINE_ELEVATED_PCT: 15,
  /** Default score method for dashboard health gauge */
  DEFAULT_SCORE_METHOD: 'anchored_zone',
  /** Dashboard score method refresh polling interval (60 seconds) */
  SCORE_POLL_INTERVAL_MS: 60_000,
} as const;

export const COLORS = {
  bgBase: '#0A0E17',
  bgCard: '#111C2E',
  bgPanel: '#16243B',
  border: '#1E314B',
  accent: '#38BDF8',
  green: '#22C55E',
  amber: '#F59E0B',
  red: '#EF4444',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
} as const;

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
export const SHOW_SCORE_LAB = import.meta.env.VITE_SHOW_SCORE_LAB !== 'false';
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
