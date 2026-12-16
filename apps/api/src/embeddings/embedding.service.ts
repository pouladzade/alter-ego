import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { dirname } from 'node:path';
import type { EmbeddingStatus } from '@alter-ego/shared';
import { EmbeddingRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import type { Embedder } from './e5-embedder';
import { loadE5Embedder } from './e5-embedder';
import { EMBEDDER_REF, MODEL_TOTAL_BYTES, MODEL_VERSION } from './model-files';
import { EmbeddingModelStore } from './model-store';

export const EMBEDDING_STORE = 'EMBEDDING_STORE';
export const EMBEDDER_LOADER = 'EMBEDDER_LOADER';
export type EmbedderLoader = (store: EmbeddingModelStore) => Promise<Embedder>;

const BATCH_SIZE = 16;
const POLL_MS = 60_000;
const PAUSE_BETWEEN_BATCHES_MS = 50;

export const defaultEmbedderLoader: EmbedderLoader = (store) =>
  loadE5Embedder(dirname(store.directory), EMBEDDER_REF);

type State = EmbeddingStatus['state'];

/**
 * Owns the local embedding model: its state (missing, downloading, ready,
 * error), the owner-confirmed download, the background indexing of passages and
 * query embedding for search. The model becomes `ready` only after every file
 * passes its checksum. Passage text is never logged.
 */
@Injectable()
export class EmbeddingService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(EmbeddingService.name);
  private readonly model = { embedderRef: EMBEDDER_REF, modelVersion: MODEL_VERSION };
  private state: State = 'missing';
  private reason: string | undefined = 'The embedding model has not been downloaded.';
  private download: { receivedBytes: number; totalBytes: number } | undefined;
  private embedder: Embedder | null = null;
  private loading: Promise<Embedder> | null = null;
  private indexing = false;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    @Inject(EmbeddingRepository) private readonly repo: EmbeddingRepository,
    @Inject(EMBEDDING_STORE) private readonly store: EmbeddingModelStore,
    @Optional()
    @Inject(EMBEDDER_LOADER)
    private readonly loader: EmbedderLoader = defaultEmbedderLoader,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refreshState();
    this.timer = setInterval(() => this.kick(), POLL_MS);
    this.timer.unref();
    this.kick();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  /** Re-checks the model files on disk and updates the state. */
  async refreshState(): Promise<void> {
    if (this.state === 'downloading') return;
    const check = await this.store.verify();
    if (check.ok) {
      this.state = 'ready';
      this.reason = undefined;
    } else {
      this.state = 'missing';
      this.reason = `The embedding model is not installed (${check.reason}).`;
    }
  }

  /** Plain capability for the health report (no owner data). */
  capability(): { available: boolean; reason?: string } {
    return this.state === 'ready'
      ? { available: true }
      : { available: false, reason: this.reason ?? 'the embedding model is not ready' };
  }

  isReady(): boolean {
    return this.state === 'ready';
  }

  status(ctx: AuthorizationContext): EmbeddingStatus {
    requireOwner(ctx);
    const counts = this.repo.counts(this.model);
    return {
      state: this.state,
      reason: this.reason,
      model: { name: EMBEDDER_REF, sizeBytes: MODEL_TOTAL_BYTES },
      download: this.state === 'downloading' ? this.download : undefined,
      passages: counts.passages,
      embedded: counts.embedded,
      indexing: this.indexing,
    };
  }

  /** Starts the owner-confirmed download; returns at once, progress is in `status`. */
  startDownload(ctx: AuthorizationContext): void {
    requireOwner(ctx);
    if (this.state === 'downloading' || this.state === 'ready') return;
    this.state = 'downloading';
    this.reason = 'Downloading the embedding model.';
    this.download = { receivedBytes: 0, totalBytes: MODEL_TOTAL_BYTES };
    void this.store
      .download((receivedBytes, totalBytes) => {
        this.download = { receivedBytes, totalBytes };
      })
      .then(() => {
        this.state = 'ready';
        this.reason = undefined;
        this.kick();
      })
      .catch((err: unknown) => {
        this.state = 'error';
        this.reason = `The download failed: ${err instanceof Error ? err.message : String(err)}`;
        this.log.warn(this.reason);
      })
      .finally(() => {
        this.download = undefined;
      });
  }

  /** Forgets all vectors and re-indexes every passage. */
  rebuild(ctx: AuthorizationContext): void {
    requireOwner(ctx);
    this.repo.clear();
    this.kick();
  }

  /** Embeds a search query; null when the model is not ready or nothing is indexed yet. */
  async embedQuery(text: string): Promise<Float32Array | null> {
    if (!this.isReady()) return null;
    try {
      return await (await this.getEmbedder()).embedQuery(text);
    } catch (err) {
      this.markError(err);
      return null;
    }
  }

  nearest(query: Float32Array, limit: number): { passageId: string; score: number }[] {
    return this.repo.nearest(this.model, query, limit);
  }

  hasVectors(): boolean {
    return this.repo.counts(this.model).embedded > 0;
  }

  /** Runs the indexing loop once if it is not already running. */
  kick(): void {
    if (this.indexing || this.stopped || !this.isReady()) return;
    if (this.repo.listUnembedded(this.model, 1).length === 0) return;
    this.indexing = true;
    void this.indexAll().finally(() => {
      this.indexing = false;
    });
  }

  private async indexAll(): Promise<void> {
    try {
      const embedder = await this.getEmbedder();
      for (;;) {
        if (this.stopped) return;
        const batch = this.repo.listUnembedded(this.model, BATCH_SIZE);
        if (batch.length === 0) return;
        const vectors = await embedder.embedPassages(batch.map((p) => p.text));
        batch.forEach((passage, i) => {
          const vector = vectors[i];
          if (vector) this.repo.save(this.model, passage.id, vector);
        });
        await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_BATCHES_MS));
      }
    } catch (err) {
      this.markError(err);
    }
  }

  private getEmbedder(): Promise<Embedder> {
    if (this.embedder) return Promise.resolve(this.embedder);
    this.loading ??= this.loader(this.store).then((e) => {
      this.embedder = e;
      return e;
    });
    this.loading.catch(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private markError(err: unknown): void {
    this.state = 'error';
    this.reason = `The embedding model could not run: ${err instanceof Error ? err.message : String(err)}`;
    this.log.warn(this.reason);
  }
}
