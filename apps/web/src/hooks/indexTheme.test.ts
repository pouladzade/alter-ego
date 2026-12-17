import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { resolveTheme } from './useTheme';
import type { Theme } from './useTheme';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const match = /<script>([\s\S]*?)<\/script>/.exec(html);
const script = match?.[1] ?? '';

/** Runs the inline script of index.html against a stored theme and a system preference. */
function runInlineScript(stored: string | null, prefersDark: boolean, contrast: string | null) {
  const dataset: Record<string, string> = {};
  const storage: Record<string, string | null> = {
    'alter-ego-theme': stored,
    'alter-ego-contrast': contrast,
  };
  runInNewContext(script, {
    document: { documentElement: { dataset } },
    localStorage: { getItem: (key: string) => storage[key] ?? null },
    window: { matchMedia: () => ({ matches: prefersDark }) },
  });
  return dataset;
}

describe('index.html theme script', () => {
  it('is found', () => {
    expect(script).toContain('alter-ego-theme');
  });

  for (const theme of ['system', 'light', 'dark'] as const satisfies readonly Theme[]) {
    for (const prefersDark of [true, false]) {
      it(`resolves "${theme}" like resolveTheme when the system prefers ${prefersDark ? 'dark' : 'light'}`, () => {
        expect(runInlineScript(theme, prefersDark, null)['theme']).toBe(
          resolveTheme(theme, prefersDark),
        );
      });
    }
  }

  it('treats nothing stored or an invalid value as system', () => {
    expect(runInlineScript(null, true, null)['theme']).toBe('dark');
    expect(runInlineScript('purple', false, null)['theme']).toBe('light');
  });

  it('sets high contrast only when stored', () => {
    expect(runInlineScript('light', false, 'high')['contrast']).toBe('high');
    expect(runInlineScript('light', false, null)['contrast']).toBeUndefined();
  });
});
