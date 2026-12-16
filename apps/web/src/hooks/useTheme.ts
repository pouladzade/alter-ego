import { useCallback, useEffect, useMemo, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark';
export type Contrast = 'default' | 'high';

const THEME_STORAGE_KEY = 'alter-ego-theme';
const CONTRAST_STORAGE_KEY = 'alter-ego-contrast';

/** The stored preference, or the default when nothing valid was stored. */
export function readStoredTheme(): Theme {
  if (typeof localStorage === 'undefined') return 'system';
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'system' || stored === 'light' || stored === 'dark') {
    return stored;
  }
  return 'system';
}

/** The stored contrast preference, or the default when nothing was stored. */
export function readStoredContrast(): Contrast {
  if (typeof localStorage === 'undefined') return 'default';
  return localStorage.getItem(CONTRAST_STORAGE_KEY) === 'high' ? 'high' : 'default';
}

/**
 * Resolve a stored theme preference to an actual theme. 'system' follows the
 * operating system preference; anything else is used as-is.
 */
export function resolveTheme(theme: Theme, prefersDark: boolean): 'light' | 'dark' {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  return prefersDark ? 'dark' : 'light';
}

/**
 * Apply a theme and contrast preference to the document element so the token
 * layer (data-theme / data-contrast) takes effect immediately.
 */
export function applyTheme(
  theme: Theme,
  contrast: Contrast,
  prefersDark: boolean,
): 'light' | 'dark' {
  const resolved = resolveTheme(theme, prefersDark);
  const html = document.documentElement;
  html.dataset.theme = resolved;
  html.dataset.contrast = contrast;
  return resolved;
}

interface ThemeControl {
  theme: Theme;
  /** The theme actually applied: 'system' is resolved to 'light' or 'dark'. */
  resolvedTheme: 'light' | 'dark';
  contrast: Contrast;
  setTheme: (next: Theme) => void;
  setContrast: (next: Contrast) => void;
}

/**
 * Theme hook. Reads the stored preference on first render, applies
 * `data-theme` and `data-contrast` to `<html>`, and persists changes to
 * `localStorage`. The default is the system preference.
 */
export function useTheme(): ThemeControl {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const [contrast, setContrast] = useState<Contrast>(readStoredContrast);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const resolved = applyTheme(theme, contrast, prefersDark);
    setResolvedTheme(resolved);
  }, [theme, contrast]);

  const setThemePreference = useCallback((next: Theme) => {
    setTheme(next);
    localStorage.setItem(THEME_STORAGE_KEY, next);
  }, []);

  const setContrastPreference = useCallback((next: Contrast) => {
    setContrast(next);
    localStorage.setItem(CONTRAST_STORAGE_KEY, next);
  }, []);

  return useMemo<ThemeControl>(
    () => ({
      theme,
      resolvedTheme,
      contrast,
      setTheme: setThemePreference,
      setContrast: setContrastPreference,
    }),
    [theme, resolvedTheme, contrast, setThemePreference, setContrastPreference],
  );
}
