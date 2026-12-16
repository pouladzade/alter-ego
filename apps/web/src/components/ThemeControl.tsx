import { useCallback } from 'react';
import { useTheme, type Theme } from '../hooks/useTheme';

/**
 * Small appearance control: theme (system / light / dark) plus a separate
 * high-contrast toggle. Both are applied through `useTheme`, which sets
 * `data-theme` and `data-contrast` on `<html>` and persists them.
 */
export function ThemeControl() {
  const { theme, contrast, setTheme, setContrast } = useTheme();

  const chooseTheme = useCallback(
    (next: Theme) => {
      void setTheme(next);
    },
    [setTheme],
  );

  const toggleContrast = useCallback(() => {
    void setContrast(contrast === 'high' ? 'default' : 'high');
  }, [contrast, setContrast]);

  return (
    <div className="theme-control" role="group" aria-label="Appearance">
      <button
        type="button"
        aria-pressed={theme === 'system'}
        onClick={() => void chooseTheme('system')}
      >
        System
      </button>
      <button
        type="button"
        aria-pressed={theme === 'light'}
        onClick={() => void chooseTheme('light')}
      >
        Light
      </button>
      <button
        type="button"
        aria-pressed={theme === 'dark'}
        onClick={() => void chooseTheme('dark')}
      >
        Dark
      </button>
      <button type="button" aria-pressed={contrast === 'high'} onClick={toggleContrast}>
        High contrast
      </button>
    </div>
  );
}
