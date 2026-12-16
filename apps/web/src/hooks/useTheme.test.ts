import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStoredContrast, readStoredTheme, resolveTheme } from './useTheme';

type StorageStub = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function stubLocalStorage(values: Record<string, string>): void {
  const storage: StorageStub = {
    getItem: (key: string) => values[key] ?? null,
    setItem: vi.fn(),
  };
  vi.stubGlobal('localStorage', storage);
}

describe('resolveTheme', () => {
  it('follows the system preference when stored is "system"', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
  });

  it('uses an explicit light or dark preference regardless of the system', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('readStoredTheme', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a valid stored theme', () => {
    stubLocalStorage({ 'alter-ego-theme': 'dark' });
    expect(readStoredTheme()).toBe('dark');
  });

  it('defaults to "system" when nothing or something invalid was stored', () => {
    stubLocalStorage({});
    expect(readStoredTheme()).toBe('system');

    stubLocalStorage({ 'alter-ego-theme': 'moon' });
    expect(readStoredTheme()).toBe('system');
  });
});

describe('readStoredContrast', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns "high" only when "high" was stored', () => {
    stubLocalStorage({ 'alter-ego-contrast': 'high' });
    expect(readStoredContrast()).toBe('high');

    stubLocalStorage({});
    expect(readStoredContrast()).toBe('default');

    stubLocalStorage({ 'alter-ego-contrast': 'nope' });
    expect(readStoredContrast()).toBe('default');
  });
});
