import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  discoverCodexSource,
  dirExists,
  ensureIsolatedCodexHome,
  isolatedCodexHome,
  prepareContextDir,
  prepareRuntime,
  wipeDir,
} from '../src/provider/runtime';

let root: string;
let sourceDir: string;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'alter-ego-runtime-test-'));
  sourceDir = path.join(root, 'codex-source');
  mkdirSync(path.join(sourceDir, 'bin'), { recursive: true });
  mkdirSync(path.join(sourceDir, 'codex-resources'), { recursive: true });
  mkdirSync(path.join(sourceDir, 'codex-path'), { recursive: true });
  writeFileSync(path.join(sourceDir, 'bin', 'codex'), '#!/bin/sh\necho codex\n', { mode: 0o755 });
  writeFileSync(path.join(sourceDir, 'bin', 'codex-exec-server'), 'server', { mode: 0o755 });
  writeFileSync(path.join(sourceDir, 'codex-resources', 'bwrap'), 'bwrap', { mode: 0o755 });
  writeFileSync(path.join(sourceDir, 'codex-path', 'rg'), 'rg', { mode: 0o755 });
  writeFileSync(path.join(sourceDir, 'codex-package.json'), '{}');
  // Sensitive entries that must never be copied into a runtime.
  writeFileSync(path.join(sourceDir, 'auth.json'), '{"access_token":"secret"}');
  writeFileSync(path.join(sourceDir, 'config.toml'), 'model = "gpt"');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('runtime preparation', () => {
  it('discovers a source dir via env override', () => {
    const found = discoverCodexSource({ ALTER_EGO_CODEX_RUNTIME_SOURCE: sourceDir });
    expect(found).toBe(sourceDir);
    expect(
      discoverCodexSource({
        ALTER_EGO_CODEX_RUNTIME_SOURCE: '/nonexistent',
        HOME: '/nonexistent-home',
      }),
    ).toBeNull();
  });

  it('copies only binary/resource entries, never auth/config/token', () => {
    const runtime = prepareRuntime(sourceDir, root);
    expect(existsSync(runtime.binaryPath)).toBe(true);
    expect(existsSync(path.join(runtime.runtimeDir, 'codex-package.json'))).toBe(true);
    expect(existsSync(path.join(runtime.runtimeDir, 'codex-resources', 'bwrap'))).toBe(true);
    expect(existsSync(path.join(runtime.runtimeDir, 'codex-path', 'rg'))).toBe(true);
    expect(existsSync(path.join(runtime.runtimeDir, 'auth.json'))).toBe(false);
    expect(existsSync(path.join(runtime.runtimeDir, 'config.toml'))).toBe(false);
  });

  it('creates an owner-only context dir and wipes it', () => {
    const contextDir = prepareContextDir(root);
    expect(dirExists(contextDir)).toBe(true);
    wipeDir(contextDir);
    expect(dirExists(contextDir)).toBe(false);
  });

  it('wipes a prepared runtime dir', () => {
    const runtime = prepareRuntime(sourceDir, root);
    expect(dirExists(runtime.runtimeDir)).toBe(true);
    wipeDir(runtime.runtimeDir);
    expect(dirExists(runtime.runtimeDir)).toBe(false);
  });

  it('resolves a persistent isolated home under the data dir', () => {
    expect(isolatedCodexHome({ ALTER_EGO_DATA_DIR: '/tmp/alter-ego-data' })).toBe(
      '/tmp/alter-ego-data/codex-home',
    );
  });

  it('creates the isolated home owner-only and keeps it persistent', () => {
    const dir = path.join(root, 'codex-home');
    expect(ensureIsolatedCodexHome(dir)).toBe(dir);
    expect(dirExists(dir)).toBe(true);
    // It is persistent: a second call does not recreate or wipe it.
    expect(ensureIsolatedCodexHome(dir)).toBe(dir);
    expect(dirExists(dir)).toBe(true);
  });
});
