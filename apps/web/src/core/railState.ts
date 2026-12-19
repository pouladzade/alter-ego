import { useCallback, useEffect, useState } from 'react';

/** Remembered in this browser: whether the rail is hidden on a wide screen, and which groups are folded. */
const HIDDEN_KEY = 'alter-ego.rail.hidden';
const FOLDED_KEY = 'alter-ego.rail.folded';
const SIDE_HIDDEN_KEY = 'alter-ego.home.side-hidden';

function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing still works; the choice lasts until reload.
  }
}

/** Reads the folded groups; anything unreadable counts as none folded. */
export function parseFolded(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Whether the rail is hidden on wide screens, remembered between visits. */
export function useRailHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => read(HIDDEN_KEY) === 'yes');
  const set = useCallback((next: boolean) => {
    write(HIDDEN_KEY, next ? 'yes' : null);
    setHidden(next);
  }, []);
  return [hidden, set];
}

/** The folded groups of the rail, remembered between visits. */
export function useFoldedGroups(): [ReadonlySet<string>, (group: string) => void] {
  const [folded, setFolded] = useState<ReadonlySet<string>>(
    () => new Set(parseFolded(read(FOLDED_KEY))),
  );
  const toggle = useCallback((group: string) => {
    setFolded((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      write(FOLDED_KEY, next.size > 0 ? JSON.stringify([...next]) : null);
      return next;
    });
  }, []);
  return [folded, toggle];
}

const WIDE = '(min-width: 960px)';

/** Whether the screen is wide enough for the rail beside the page; narrower, it is a drawer. */
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(
    () => typeof window === 'undefined' || window.matchMedia(WIDE).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const onChange = (): void => setWide(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
}

/** Whether Home's right column (Needs you, What's new, Today) is hidden on wide screens. */
export function useSideHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => read(SIDE_HIDDEN_KEY) === 'yes');
  const set = useCallback((next: boolean) => {
    write(SIDE_HIDDEN_KEY, next ? 'yes' : null);
    setHidden(next);
  }, []);
  return [hidden, set];
}
