import { Inject, Injectable } from '@nestjs/common';
import { appVersion } from '@alter-ego/shared';
import type { CapabilityStatus, HealthReport } from '@alter-ego/shared';
import {
  openDatabase,
  enableVectorExtension,
  runMigrations,
  allMigrations,
  resolveDataDir,
} from '@alter-ego/storage';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ProviderService } from '../provider/provider.service';

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

@Injectable()
export class HealthService {
  private readonly startedAt = Date.now();

  constructor(@Inject(ProviderService) private readonly provider: ProviderService) {}

  report(): HealthReport {
    const database = this.checkDatabase();
    const fullTextSearch = this.checkFullTextSearch();
    const vectorSearch = this.checkVectorSearch();
    const providerStatus = this.provider.getStatus();

    return {
      status: database.available ? 'ok' : 'degraded',
      version: appVersion,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      capabilities: {
        database: { available: database.available, reason: database.reason },
        fullTextSearch,
        vectorSearch,
        embedding: {
          available: false,
          reason: 'no pinned local embedding model adopted (embedder Gate unresolved)',
        },
        provider: {
          available: providerStatus.availability === 'available',
          reason:
            providerStatus.availability === 'available'
              ? undefined
              : (providerStatus.reason ?? 'provider unavailable'),
        },
        browser: { available: false, reason: 'browser automation not implemented' },
        backup: { available: true },
        retention: { available: true },
      },
      setup: {
        databaseInitialized: database.available,
        migrationsApplied: database.migrationsApplied,
      },
    };
  }

  private checkDatabase(): {
    available: boolean;
    reason?: string;
    migrationsApplied: number;
  } {
    try {
      const dir = resolveDataDir();
      mkdirSync(dir, { recursive: true });
      const db = openDatabase(join(dir, 'alter-ego.sqlite'));
      try {
        runMigrations(db, allMigrations);
        const row = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as {
          n: number;
        };
        return { available: true, migrationsApplied: row.n };
      } finally {
        db.close();
      }
    } catch (err) {
      return { available: false, reason: message(err), migrationsApplied: 0 };
    }
  }

  private checkFullTextSearch(): CapabilityStatus {
    try {
      const db = openDatabase(':memory:');
      try {
        db.exec('CREATE VIRTUAL TABLE probe USING fts5(body)');
        return { available: true };
      } finally {
        db.close();
      }
    } catch (err) {
      return { available: false, reason: message(err) };
    }
  }

  private checkVectorSearch(): CapabilityStatus {
    try {
      const db = openDatabase(':memory:');
      try {
        enableVectorExtension(db);
        db.exec('CREATE VIRTUAL TABLE probe USING vec0(embedding float[4])');
        return { available: true };
      } finally {
        db.close();
      }
    } catch (err) {
      return { available: false, reason: message(err) };
    }
  }
}
