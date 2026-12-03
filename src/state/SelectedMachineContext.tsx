import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { repository } from '../data';
import type { Machine } from '../data/types';

interface SelectedMachineContextValue {
  machines: Machine[];
  selectedMachine: Machine | null;
  selectedMachineId: string | null;
  setSelectedMachineId: (id: string) => void;
  loading: boolean;
  error: string | null;
  reloadMachines: () => Promise<void>;
}

const SelectedMachineContext = createContext<SelectedMachineContextValue | null>(null);

/**
 * Holds the machine roster and active machine selection for all monitoring screens.
 */
export function SelectedMachineProvider({ children }: { children: ReactNode }) {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await repository.getMachines({ signal });
      if (signal?.aborted) return;
      setMachines(list);
      setSelectedMachineId((prev) => {
        if (prev && list.some((m) => m.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load machines.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const reloadMachines = useCallback(async () => {
    await load();
  }, [load]);

  const selectedMachine = useMemo(
    () => machines.find((m) => m.id === selectedMachineId) ?? null,
    [machines, selectedMachineId],
  );

  const value = useMemo<SelectedMachineContextValue>(
    () => ({
      machines,
      selectedMachine,
      selectedMachineId,
      setSelectedMachineId,
      loading,
      error,
      reloadMachines,
    }),
    [machines, selectedMachine, selectedMachineId, loading, error, reloadMachines],
  );

  return (
    <SelectedMachineContext.Provider value={value}>
      {children}
    </SelectedMachineContext.Provider>
  );
}

export function useSelectedMachine(): SelectedMachineContextValue {
  const ctx = useContext(SelectedMachineContext);
  if (!ctx) {
    throw new Error('useSelectedMachine must be used inside SelectedMachineProvider');
  }
  return ctx;
}
