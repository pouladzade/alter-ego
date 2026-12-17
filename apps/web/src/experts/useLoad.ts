import { useCallback, useEffect, useRef, useState } from 'react';

export type Loaded<T> =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };

/** Loads once and again whenever `key` changes. Late answers of an older key are dropped. */
export function useLoad<T>(
  load: () => Promise<T>,
  key: string,
): { result: Loaded<T>; reload: () => void; set: (data: T) => void } {
  const [result, setResult] = useState<Loaded<T>>({ state: 'loading' });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let current = true;
    setResult((previous) => (previous.state === 'ready' ? previous : { state: 'loading' }));
    loadRef
      .current()
      .then((data) => {
        if (current) setResult({ state: 'ready', data });
      })
      .catch((error: unknown) => {
        if (current) {
          setResult({
            state: 'error',
            message: error instanceof Error ? error.message : 'Something went wrong.',
          });
        }
      });
    return () => {
      current = false;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const set = useCallback((data: T) => setResult({ state: 'ready', data }), []);
  return { result, reload, set };
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}
