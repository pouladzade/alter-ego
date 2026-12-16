import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { EMBEDDER_REF, MODEL_FILES } from './model-files';
import type { ModelFile } from './model-files';

export type Fetcher = (url: string) => Promise<Response>;

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/**
 * The model directory under the data folder. `verify` is the only way the
 * model becomes usable: every file must exist and match its pinned hash.
 * `download` fetches into `.part` files, checks each hash, and only then moves
 * the file into place, so a half-finished or tampered download is never used.
 */
export class EmbeddingModelStore {
  readonly directory: string;

  constructor(
    dataDir: string,
    private readonly fetcher: Fetcher = (url) => fetch(url),
    private readonly files: readonly ModelFile[] = MODEL_FILES,
  ) {
    this.directory = join(dataDir, 'models', EMBEDDER_REF);
  }

  async verify(): Promise<{ ok: true } | { ok: false; reason: string }> {
    for (const f of this.files) {
      const path = join(this.directory, f.path);
      try {
        const info = await stat(path);
        if (info.size !== f.sizeBytes) return { ok: false, reason: `${f.path} has the wrong size` };
      } catch {
        return { ok: false, reason: `${f.path} is missing` };
      }
      if ((await sha256Of(path)) !== f.sha256) {
        return { ok: false, reason: `${f.path} does not match its checksum` };
      }
    }
    return { ok: true };
  }

  async download(onProgress: (receivedBytes: number, totalBytes: number) => void): Promise<void> {
    let received = 0;
    const total = this.files.reduce((sum, f) => sum + f.sizeBytes, 0);
    for (const f of this.files) {
      await this.fetchOne(f, (chunk) => {
        received += chunk;
        onProgress(received, total);
      });
    }
    const check = await this.verify();
    if (!check.ok) throw new Error(check.reason);
  }

  private async fetchOne(f: ModelFile, onChunk: (bytes: number) => void): Promise<void> {
    const target = join(this.directory, f.path);
    const part = `${target}.part`;
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const res = await this.fetcher(f.url);
    if (!res.ok || !res.body) throw new Error(`download of ${f.path} failed (${res.status})`);
    try {
      const hash = createHash('sha256');
      let size = 0;
      const source = Readable.fromWeb(res.body as WebReadableStream);
      source.on('data', (chunk: Buffer) => {
        hash.update(chunk);
        size += chunk.length;
        onChunk(chunk.length);
      });
      await pipeline(source, createWriteStream(part, { mode: 0o600 }));
      if (size !== f.sizeBytes || hash.digest('hex') !== f.sha256) {
        throw new Error(`${f.path} did not match its checksum`);
      }
      await rename(part, target);
    } catch (err) {
      await rm(part, { force: true });
      throw err;
    }
  }
}
