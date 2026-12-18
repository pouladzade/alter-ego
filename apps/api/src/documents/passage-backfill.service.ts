import { Inject, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  PASSAGE_MAX_WORDS,
  AppMetaRepository,
  VaultRepository,
  cutPassages,
  wordCount,
} from '@alter-ego/storage';
import { EmbeddingService } from '../embeddings/embedding.service';

const BACKFILL_KEY = 'passages-backfill-v1';
const YIELD_MS = 5;

function textHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * One-time background job: pages ingested before short passages existed are one
 * long passage each, so the embedding model only ever saw their first few
 * hundred tokens. This job replaces every still-live long passage with its
 * short passages (page number and offsets kept exact), invalidating the old
 * passage the same way file deletion does, so FTS and vectors stay in step.
 * It records its completion in `app_meta`, so after one clean run it never runs
 * again on later starts, and new passages are indexed by the normal embedding
 * backfill.
 */
@Injectable()
export class PassageBackfillService implements OnModuleInit {
  private readonly log = new Logger(PassageBackfillService.name);
  private running = false;

  constructor(
    @Inject(VaultRepository) private readonly vault: VaultRepository,
    @Inject(AppMetaRepository) private readonly meta: AppMetaRepository,
    @Optional() @Inject(EmbeddingService) private readonly embeddings?: EmbeddingService,
  ) {}

  onModuleInit(): void {
    // Never run synchronously inside module initialisation: a huge archive
    // would block startup. Start on the next tick, like the embedding indexer.
    setImmediate(() => this.kick());
  }

  kick(): void {
    if (this.running) return;
    this.running = true;
    void this.run()
      .catch((err: unknown) => {
        this.log.warn(
          `Passage backfill failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      })
      .finally(() => {
        this.running = false;
      });
  }

  /** Replaces every over-long passage with its short passages; returns how many were replaced. */
  async run(): Promise<number> {
    if (this.meta.get(BACKFILL_KEY) !== null) return 0;

    let replaced = 0;
    for (const page of this.vault.listLongPassages()) {
      for (const passage of page) {
        if (wordCount(passage.text) <= PASSAGE_MAX_WORDS) continue;
        const spans = cutPassages(passage.text).map((span) => ({
          ...span,
          textHash: textHash(span.text),
        }));
        if (this.vault.replacePassage(passage, spans)) {
          replaced += 1;
        }
      }
      // Yield between pages so a large archive does not starve other work.
      await new Promise((resolve) => setTimeout(resolve, YIELD_MS));
    }

    // Record completion only after the whole run finished without error.
    this.meta.set(BACKFILL_KEY, new Date().toISOString());
    if (replaced > 0) {
      this.embeddings?.kick();
    }
    return replaced;
  }
}
