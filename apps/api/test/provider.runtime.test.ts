import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  discoverCodexSource,
  dirExists,
  ensureIsolatedCodexHome,
  isolatedCodexHome,
  prepareContextDir,
  prepareRuntime,
  unexpectedIsolatedHomeConfigFiles,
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

  it('rejects a symlink used as the isolated home itself', () => {
    const target = path.join(root, 'real-codex-home');
    const link = path.join(root, 'linked-codex-home');
    mkdirSync(target, { recursive: true });
    symlinkSync(target, link);
    expect(() => ensureIsolatedCodexHome(link)).toThrow(/symlink/);
  });
});

describe('unexpectedIsolatedHomeConfigFiles', () => {
  it('accepts an empty home or one containing only auth.json', () => {
    const empty = path.join(root, 'home-empty');
    mkdirSync(empty, { recursive: true });
    expect(unexpectedIsolatedHomeConfigFiles(empty)).toEqual([]);

    const authed = path.join(root, 'home-authed');
    mkdirSync(authed, { recursive: true });
    writeFileSync(path.join(authed, 'auth.json'), '{"access_token":"secret"}');
    expect(unexpectedIsolatedHomeConfigFiles(authed)).toEqual([]);
  });

  it('flags an inherited config.toml, config.json, or MCP directory', () => {
    const dir = path.join(root, 'home-config');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'config.toml'), 'model = "gpt"');
    expect(unexpectedIsolatedHomeConfigFiles(dir)).toContain('config.toml');

    const mcpDir = path.join(root, 'home-mcp');
    mkdirSync(path.join(mcpDir, 'mcp'), { recursive: true });
    writeFileSync(path.join(mcpDir, 'mcp', 'server.json'), '{}');
    expect(unexpectedIsolatedHomeConfigFiles(mcpDir)).toEqual(['mcp']);
  });

  it('flags a config file nested in a subdirectory', () => {
    const dir = path.join(root, 'home-nested');
    mkdirSync(path.join(dir, 'sub'), { recursive: true });
    writeFileSync(path.join(dir, 'sub', 'config.toml'), 'model = "gpt"');
    expect(unexpectedIsolatedHomeConfigFiles(dir)).toEqual(['sub/config.toml']);
  });

  it('flags a symlinked auth.json (could point at the owner real auth)', () => {
    const dir = path.join(root, 'home-auth-symlink');
    mkdirSync(dir, { recursive: true });
    const realAuth = path.join(root, 'real-auth.json');
    writeFileSync(realAuth, '{"access_token":"secret"}');
    symlinkSync(realAuth, path.join(dir, 'auth.json'));
    expect(unexpectedIsolatedHomeConfigFiles(dir)).toEqual(['auth.json']);
  });

  it('flags a symlinked config file or directory (never follows the link)', () => {
    const dir = path.join(root, 'home-config-symlink');
    mkdirSync(dir, { recursive: true });
    const realConfig = path.join(root, 'real-config.toml');
    writeFileSync(realConfig, 'model = "gpt"');
    symlinkSync(realConfig, path.join(dir, 'config.toml'));
    expect(unexpectedIsolatedHomeConfigFiles(dir)).toEqual(['config.toml']);

    const dir2 = path.join(root, 'home-dir-symlink');
    mkdirSync(dir2, { recursive: true });
    const realDir = path.join(root, 'somewhere-else');
    mkdirSync(realDir, { recursive: true });
    symlinkSync(realDir, path.join(dir2, 'mcp'));
    expect(unexpectedIsolatedHomeConfigFiles(dir2)).toEqual(['mcp']);
  });

  it('rejects plugin and instruction directories before an app-server can start', () => {
    const dir = path.join(root, 'home-plugin');
    mkdirSync(path.join(dir, 'plugins'), { recursive: true });
    expect(unexpectedIsolatedHomeConfigFiles(dir)).toEqual(['plugins']);
  });

  it('fails closed when the isolated home cannot be scanned', () => {
    expect(unexpectedIsolatedHomeConfigFiles(path.join(root, 'missing-home'))).toEqual(['.']);
  });
});
