import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PASSAGE_MAX_WORDS, VaultRepository, cutPassages, wordCount } from '@alter-ego/storage';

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
 * It is idempotent (the next run changes nothing) and resumable (a restart
 * picks up whatever long passages remain). New passages are indexed by the
 * normal embedding backfill.
 */
@Injectable()
export class PassageBackfillService implements OnModuleInit {
  private readonly log = new Logger(PassageBackfillService.name);
  private running = false;

  constructor(@Inject(VaultRepository) private readonly vault: VaultRepository) {}

  onModuleInit(): void {
    this.kick();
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
    let replaced = 0;
    for (const passage of this.vault.listLongPassages()) {
      if (wordCount(passage.text) <= PASSAGE_MAX_WORDS) continue;
      const spans = cutPassages(passage.text).map((span) => ({
        ...span,
        textHash: textHash(span.text),
      }));
      this.vault.replacePassage(passage, spans);
      replaced += 1;
      await new Promise((resolve) => setTimeout(resolve, YIELD_MS));
    }
    return replaced;
  }
}
