import { useMemo, useRef } from 'react';

/** Attempts survive reload and navigation in the administrator's browser tab. */
export function useRequestId(administratorId: string | undefined, path: string) {
  const fallback = useRef(new Map<string, string>());

  return useMemo(() => {
    const keyFor = (parameters: Record<string, unknown>) => {
      const fields = Object.entries(parameters).sort(([left], [right]) => left.localeCompare(right));
      return 'admin-grant:' + JSON.stringify([administratorId, path, fields], (_key, value: unknown) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
          : value,
      );
    };

    return {
      get(parameters: Record<string, unknown>): string {
        const key = keyFor(parameters);
        let current = fallback.current.get(key);
        try {
          current = sessionStorage.getItem(key) ?? current;
        } catch {
          // Browser policy can disable storage for this tab.
        }
        if (current) return current;

        const requestId = crypto.randomUUID();
        try {
          sessionStorage.setItem(key, requestId);
        } catch {
          fallback.current.set(key, requestId);
        }
        return requestId;
      },
      finish(parameters: Record<string, unknown>, requestId?: string) {
        const key = keyFor(parameters);
        if (!requestId || fallback.current.get(key) === requestId) fallback.current.delete(key);
        try {
          if (!requestId || sessionStorage.getItem(key) === requestId) sessionStorage.removeItem(key);
        } catch {
          // Browser policy can disable storage for this tab.
        }
      },
    };
  }, [administratorId, path]);
}
