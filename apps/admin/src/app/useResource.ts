import { useCallback, useEffect, useState } from 'react';
import { getErrorMessage } from '../api/http';

type ResourceState<T> = {
  /** The load that produced this state. Anything else on screen is still loading. */
  source: { load: () => Promise<T>; attempt: number } | null;
  data: T | null;
  error: string | null;
};

/**
 * Loads data when the page opens and whenever `load` changes, so wrap `load` in
 * useCallback. Answers that arrive after a newer load or after unmounting are ignored.
 */
export function useResource<T>(load: () => Promise<T>, fallbackError: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ResourceState<T>>({ source: null, data: null, error: null });
  const isLoading = state.source?.load !== load || state.source.attempt !== attempt;

  useEffect(() => {
    let isActive = true;
    const source = { load, attempt };

    load().then(
      (data) => {
        if (isActive) {
          setState({ source, data, error: null });
        }
      },
      (error: unknown) => {
        if (isActive) {
          setState((current) => ({ ...current, source, error: getErrorMessage(error, fallbackError) }));
        }
      },
    );

    return () => {
      isActive = false;
    };
  }, [attempt, fallbackError, load]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  /** Changes data that has been loaded. */
  const update = useCallback(
    (change: (data: T) => T) => setState((current) => ({ ...current, data: change(current.data!) })),
    [],
  );

  return {
    /** The last loaded data. It stays available during a reload and after a failed one. */
    data: state.data,
    error: isLoading ? null : state.error,
    isLoading,
    reload,
    update,
  };
}
