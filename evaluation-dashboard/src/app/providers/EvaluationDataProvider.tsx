import React, { createContext, useContext, useEffect, useState } from 'react';
import { loadEvaluationSnapshot, type EvaluationSnapshot } from '@/services/evaluationApi';

interface EvaluationContextValue {
  loading: boolean;
  loadError: string | null;
  snapshot: EvaluationSnapshot | null;
  reload: () => void;
}

const EvaluationContext = createContext<EvaluationContextValue>({
  loading: true,
  loadError: null,
  snapshot: null,
  reload: () => {}
});

export const EvaluationDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<EvaluationSnapshot | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    loadEvaluationSnapshot()
      .then((snap) => {
        if (!cancelled) {
          setSnapshot(snap);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  return (
    <EvaluationContext.Provider
      value={{
        loading,
        loadError,
        snapshot,
        reload: () => setTick((t) => t + 1)
      }}
    >
      {children}
    </EvaluationContext.Provider>
  );
};

export function useEvaluationData(): EvaluationContextValue {
  return useContext(EvaluationContext);
}
