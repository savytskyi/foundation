import { createContext, useCallback, useContext, useEffect, useRef, type PropsWithChildren } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';

const UnsavedChangesContext = createContext<(hasChanges: boolean) => void>(() => undefined);

export function confirmDiscard(): boolean {
  return window.confirm('You have unsaved changes. Discard them?');
}

/** Asks before the admin leaves the page while `hasChanges` is true. */
export function useUnsavedChanges(hasChanges: boolean) {
  const report = useContext(UnsavedChangesContext);

  useEffect(() => {
    report(hasChanges);
    return () => report(false);
  }, [hasChanges, report]);
}

/** Needs a data router, because only those can hold back a navigation. */
export function UnsavedChangesGuard({ children }: PropsWithChildren) {
  const hasChangesRef = useRef(false);
  const report = useCallback((hasChanges: boolean) => {
    hasChangesRef.current = hasChanges;
  }, []);

  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) =>
      hasChangesRef.current &&
      nextLocation.pathname !== currentLocation.pathname &&
      // The session has ended, so staying is not possible.
      nextLocation.pathname !== '/login',
    [],
  );
  const blocker = useBlocker(shouldBlock);

  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (confirmDiscard()) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    }
  }, [blocker]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasChangesRef.current) {
        event.preventDefault();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  return <UnsavedChangesContext.Provider value={report}>{children}</UnsavedChangesContext.Provider>;
}
