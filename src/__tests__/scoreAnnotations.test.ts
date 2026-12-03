import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  loadAnnotations,
  removeAnnotation,
  saveAnnotations,
  type ScoreAnnotation,
  type StorageLike,
} from '../features/scores/scoreAnnotations';

function createTestStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
}

describe('scoreAnnotations storage', () => {
  it('loads empty array when no annotations exist', () => {
    const storage = createTestStorage();
    const list = loadAnnotations('motor-01', storage);
    expect(list).toEqual([]);
  });

  it('saves and loads annotations correctly', () => {
    const storage = createTestStorage();
    const item: ScoreAnnotation = {
      id: 'ann-1',
      machineId: 'motor-01',
      type: 'Known healthy',
      label: 'Initial run',
      startIso: '2026-11-10T00:00:00.000Z',
      endIso: '2026-11-11T00:00:00.000Z',
      note: 'Normal baseline operation',
      createdAt: '2026-11-10T00:00:00.000Z',
    };

    saveAnnotations('motor-01', [item], storage);
    const loaded = loadAnnotations('motor-01', storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].label).toBe('Initial run');
  });

  it('adds and removes annotations dynamically', () => {
    const storage = createTestStorage();
    const updated = addAnnotation(
      'motor-01',
      {
        type: 'Maintenance done',
        label: 'Bearing replacement',
        startIso: '2026-11-12T10:00:00.000Z',
        endIso: '2026-11-12T12:00:00.000Z',
        note: 'Replaced DE bearing',
      },
      storage,
    );

    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBeDefined();
    expect(updated[0].label).toBe('Bearing replacement');

    const remaining = removeAnnotation('motor-01', updated[0].id, storage);
    expect(remaining).toHaveLength(0);
    expect(loadAnnotations('motor-01', storage)).toEqual([]);
  });
});
