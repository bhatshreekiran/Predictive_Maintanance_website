export type AnnotationType =
  | 'Known healthy'
  | 'Known fault'
  | 'Maintenance done'
  | 'Custom';

export interface ScoreAnnotation {
  id: string;
  machineId: string;
  type: AnnotationType;
  label: string;
  startIso: string;
  endIso: string;
  note: string;
  createdAt: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const memoryStore = new Map<string, string>();

function getStorage(custom?: StorageLike): StorageLike {
  if (custom) return custom;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return {
    getItem: (k) => memoryStore.get(k) ?? null,
    setItem: (k, v) => memoryStore.set(k, v),
    removeItem: (k) => memoryStore.delete(k),
  };
}

const STORAGE_PREFIX = 'cogxar_scores_annotations_';

function getStorageKey(machineId: string): string {
  return `${STORAGE_PREFIX}${machineId}`;
}

export function loadAnnotations(
  machineId: string,
  storage?: StorageLike,
): ScoreAnnotation[] {
  try {
    const s = getStorage(storage);
    const raw = s.getItem(getStorageKey(machineId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn(`Failed to load annotations for ${machineId}:`, err);
    return [];
  }
}

export function saveAnnotations(
  machineId: string,
  annotations: ScoreAnnotation[],
  storage?: StorageLike,
): void {
  try {
    const s = getStorage(storage);
    s.setItem(getStorageKey(machineId), JSON.stringify(annotations));
  } catch (err) {
    console.warn(`Failed to save annotations for ${machineId}:`, err);
  }
}

export function addAnnotation(
  machineId: string,
  annotation: Omit<ScoreAnnotation, 'id' | 'createdAt' | 'machineId'>,
  storage?: StorageLike,
): ScoreAnnotation[] {
  const current = loadAnnotations(machineId, storage);
  const newRecord: ScoreAnnotation = {
    ...annotation,
    id: `ann_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    machineId,
    createdAt: new Date().toISOString(),
  };
  const updated = [...current, newRecord];
  saveAnnotations(machineId, updated, storage);
  return updated;
}

export function removeAnnotation(
  machineId: string,
  id: string,
  storage?: StorageLike,
): ScoreAnnotation[] {
  const current = loadAnnotations(machineId, storage);
  const updated = current.filter((a) => a.id !== id);
  saveAnnotations(machineId, updated, storage);
  return updated;
}
