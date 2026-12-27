import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError, type JsonRequest } from '../api/http';
import { useAuth } from './AuthProvider';

/**
 * Loads what a page shows and reloads it on demand. Only the latest load counts: starting
 * another one or leaving the page cancels the requests that are still on their way.
 * A failed reload keeps the data that is already on screen.
 *
 * `load` must be a stable function, for example one defined outside the component.
 */
export function useApiData<T>(
  load: (request: JsonRequest) => Promise<T>,
  fallbackMessage: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    latest.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    latest.current = controller;
    setError(null);

    try {
      const nextData = await load((path, init) => apiFetch(path, { ...init, signal }));
      if (!signal.aborted) {
        setData(nextData);
      }
    } catch (loadError) {
      if (!signal.aborted) {
        setError(describeError(loadError, fallbackMessage));
      }
    }
  }, [apiFetch, fallbackMessage, load]);

  useEffect(() => {
    if (enabled) {
      void reload();
    }

    return () => latest.current?.abort();
  }, [enabled, reload]);

  return { data, error, reload };
}
