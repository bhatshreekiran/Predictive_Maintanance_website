import type { MachineRunState } from '../../data/types';
import type { NotificationItem, ToastItem } from './types';

export interface StatusTransitionResult {
  nextStatus: MachineRunState;
  event: 'went-offline' | 'back-online' | null;
  notification: NotificationItem | null;
  toast: ToastItem | null;
}

/**
 * Evaluates a machine status poll against the previous known run state.
 * Emits a local session-only warning on transition to 'offline' and an info
 * event when data resumes ('running' | 'stopped'). Fires once per transition.
 */
export function evaluateStatusTransition(
  prevStatus: MachineRunState | undefined,
  nextStatus: MachineRunState,
  machineId: string,
  machineName: string,
  nowIso: string,
  localSeq: number,
): StatusTransitionResult {
  if (prevStatus === undefined || prevStatus === nextStatus) {
    return { nextStatus, event: null, notification: null, toast: null };
  }

  if (nextStatus === 'offline') {
    const reason = `No data received from ${machineName} for over 1 minute`;
    const key = `local:offline:${machineId}:${localSeq}`;
    return {
      nextStatus,
      event: 'went-offline',
      notification: {
        key,
        alertId: null,
        machineId,
        machineName,
        ts: nowIso,
        severity: 'warning',
        reason,
        value: null,
        sessionOnly: true,
      },
      toast: {
        key,
        alertId: null,
        machineId,
        machineName,
        ts: nowIso,
        severity: 'warning',
        reason,
        value: null,
      },
    };
  }

  if (prevStatus === 'offline' && (nextStatus === 'running' || nextStatus === 'stopped')) {
    const reason = `${machineName} is back online`;
    const key = `local:online:${machineId}:${localSeq}`;
    return {
      nextStatus,
      event: 'back-online',
      notification: {
        key,
        alertId: null,
        machineId,
        machineName,
        ts: nowIso,
        severity: 'info',
        reason,
        value: null,
        sessionOnly: true,
      },
      toast: {
        key,
        alertId: null,
        machineId,
        machineName,
        ts: nowIso,
        severity: 'info',
        reason,
        value: null,
      },
    };
  }

  return { nextStatus, event: null, notification: null, toast: null };
}
