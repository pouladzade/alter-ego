import { useMemo, useSyncExternalStore } from 'react';
import { parseHash } from './navigation';
import type { Route } from './navigation';

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function snapshot(): string {
  return window.location.hash;
}

/** The open screen, read from `location.hash`; reload and Back work. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => parseHash(hash), [hash]);
}
