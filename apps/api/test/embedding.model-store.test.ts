import { describe, it, expect, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EmbeddingModelStore } from '../src/embeddings/model-store';
import type { ModelFile } from '../src/embeddings/model-files';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function fileSpec(path: string, body: string, lie = false): ModelFile {
  return {
    path,
    url: `https://example.invalid/${path}`,
    sha256: createHash('sha256')
      .update(lie ? 'something else' : body)
      .digest('hex'),
    sizeBytes: Buffer.byteLength(body),
  };
}

const A = '{"a":1}';
const M = 'binary-ish content';
const bodies: Record<string, string> = { 'a.json': A, 'onnx/m.onnx': M };
const fetcher = (url: string): Promise<Response> => {
  const key = url.replace('https://example.invalid/', '');
  return Promise.resolve(
    new Response(bodies[key] ?? 'missing', { status: bodies[key] ? 200 : 404 }),
  );
};

function setup(files: ModelFile[]) {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-model-'));
  dirs.push(dir);
  return { dir, store: new EmbeddingModelStore(dir, fetcher, files) };
}

describe('EmbeddingModelStore', () => {
  it('reports a missing model, downloads it, and verifies every file', async () => {
    const { store } = setup([fileSpec('a.json', A), fileSpec('onnx/m.onnx', M)]);
    expect((await store.verify()).ok).toBe(false);

    const progress: number[] = [];
    await store.download((received) => progress.push(received));
    expect((await store.verify()).ok).toBe(true);
    expect(progress.at(-1)).toBe(Buffer.byteLength(A) + Buffer.byteLength(M));
  });

  it('rejects a file whose checksum does not match and leaves nothing behind', async () => {
    const { store } = setup([fileSpec('a.json', A, true)]);
    await expect(store.download(() => undefined)).rejects.toThrow(/checksum/);
    expect(existsSync(join(store.directory, 'a.json'))).toBe(false);
    expect(readdirSync(store.directory).filter((n) => n.endsWith('.part'))).toHaveLength(0);
    expect((await store.verify()).ok).toBe(false);
  });

  it('fails when the server answers with an error status', async () => {
    const { store } = setup([fileSpec('b.json', 'x')]);
    await expect(store.download(() => undefined)).rejects.toThrow(/404/);
  });

  it('detects a file changed on disk after the download', async () => {
    const { store } = setup([fileSpec('a.json', A)]);
    await store.download(() => undefined);
    writeFileSync(join(store.directory, 'a.json'), '{"a":2}');
    const check = await store.verify();
    expect(check.ok).toBe(false);
  });
});
