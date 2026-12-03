import type { AlertSeverity } from '../../data/types';

/**
 * Plays a short synthesized alert beep using the Web Audio API (no audio file required).
 * Fails silently in environments without AudioContext or when autoplay is blocked.
 */
export function playAlertBeep(severity: AlertSeverity): void {
  if (typeof window === 'undefined') return;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = severity === 'critical' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(severity === 'critical' ? 880 : 620, ctx.currentTime);

    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.23);

    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore audio playback errors
  }
}
