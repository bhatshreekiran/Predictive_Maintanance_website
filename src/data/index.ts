import { USE_MOCK } from '../config/appConfig';
import { createMockRepository, type MockRepository } from './mockRepository';
import type { VibrationRepository } from './repository';
import { SupabaseRepository } from './supabaseRepository';
import type { MockScenario } from './types';

function readInitialMockScenario(): MockScenario {
  if (typeof window === 'undefined') return 'normal';
  const param = new URLSearchParams(window.location.search).get('mock');
  const valid: MockScenario[] = [
    'normal',
    'warning',
    'alarm',
    'stopped',
    'offline',
    'empty',
    'error',
    'demo-alerts',
  ];
  return valid.includes(param as MockScenario) ? (param as MockScenario) : 'normal';
}

const mockInstance: MockRepository | null = USE_MOCK
  ? createMockRepository(readInitialMockScenario())
  : null;

const supabaseInstance: SupabaseRepository | null = USE_MOCK ? null : new SupabaseRepository();

export const repository: VibrationRepository = USE_MOCK ? mockInstance! : supabaseInstance!;

export function getRepository(): VibrationRepository {
  return repository;
}

export function getMockController(): MockRepository | null {
  return mockInstance;
}
