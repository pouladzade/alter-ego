import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { ExpertOrigin } from '@alter-ego/shared';
import { ExpertRepository } from '@alter-ego/storage';
import { unpackExpert } from './expert-archive';
import { loadExpertFiles, loadExpertFolder } from './expert-loader';
import type { LoadResult, LoadedExpert } from './expert-loader';
import { roleFiles } from './role-files';

export const EXPERT_SOURCES = 'EXPERT_SOURCES';
export const EXPERT_CLOCK = 'EXPERT_CLOCK';

/** The files an expert was loaded from, and who they belong to. */
export interface ExpertOriginal {
  origin: ExpertOrigin;
  files: Map<string, Buffer>;
}

/** A folder that holds expert folders. Built-in experts start on; others start off. */
export interface ExpertSource {
  dir: string;
  builtin: boolean;
}

export interface SkippedExpert {
  folder: string;
  problems: string[];
}

/**
 * The folder with the experts that ship with the app. It sits next to `apps/`
 * and is found by walking up from this file, so it works from source and from
 * the build alike.
 */
export function findBuiltinExpertsDir(from: string = __dirname): string | null {
  for (let dir = from, i = 0; i < 8; i += 1, dir = dirname(dir)) {
    const candidate = join(dir, 'experts');
    if (
      existsSync(candidate) &&
      readdirSync(candidate, { withFileTypes: true }).some(
        (e) => e.isDirectory() && existsSync(join(candidate, e.name, 'manifest.json')),
      )
    ) {
      return candidate;
    }
  }
  return null;
}

/** The default sources: built-in experts, plus a development folder named by the environment. */
export function defaultExpertSources(env: NodeJS.ProcessEnv = process.env): ExpertSource[] {
  const sources: ExpertSource[] = [];
  const builtin = findBuiltinExpertsDir();
  if (builtin) {
    sources.push({ dir: builtin, builtin: true });
  }
  const extra = env['ALTER_EGO_EXPERTS_DIR'];
  if (extra) {
    sources.push({ dir: extra, builtin: false });
  }
  return sources;
}

/** The experts that loaded. A bad one is listed in the log and skipped; the app still starts. */
@Injectable()
export class ExpertRegistry implements OnModuleInit {
  private readonly log = new Logger('Experts');
  private readonly loaded = new Map<string, LoadedExpert>();
  private readonly originals = new Map<string, ExpertOriginal>();
  skipped: SkippedExpert[] = [];

  constructor(
    @Inject(EXPERT_SOURCES) private readonly sources: ExpertSource[],
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(EXPERT_CLOCK) private readonly clock: () => Date,
  ) {}

  onModuleInit(): void {
    this.reload();
  }

  reload(): void {
    this.loaded.clear();
    this.originals.clear();
    this.skipped = [];
    const at = this.clock().toISOString();
    for (const source of this.sources) {
      if (!existsSync(source.dir)) {
        continue;
      }
      const folders = readdirSync(source.dir).sort();
      for (const name of folders) {
        const dir = join(source.dir, name);
        if (!lstatSync(dir).isDirectory() && !lstatSync(dir).isSymbolicLink()) {
          continue;
        }
        this.add(name, loadExpertFolder(dir), source.builtin ? 'builtin' : 'folder', at);
      }
    }
    // Roles the owner made in the app go through the same checks as any other expert.
    for (const role of this.records.roles()) {
      this.add(role.id, loadExpertFiles(roleFiles(role)), 'role', at);
    }
    for (const { id, archive } of this.records.packages()) {
      const { files, problems } = unpackExpert(archive);
      this.add(id, loadExpertFiles(files, problems), 'own', at);
    }
  }

  private add(name: string, result: LoadResult, origin: ExpertOrigin, at: string): void {
    if (!result.ok) {
      this.skip(name, result.problems);
      return;
    }
    const { manifest, contentHash } = result.expert;
    if (this.loaded.has(manifest.id)) {
      this.skip(name, [`the id "${manifest.id}" is already used by another expert`]);
      return;
    }
    this.records.ensure(manifest.id, origin === 'builtin', at);
    this.records.recordVersion(manifest.id, manifest.version, contentHash, at);
    this.loaded.set(manifest.id, result.expert);
    this.originals.set(manifest.id, { origin, files: result.files });
  }

  private skip(folder: string, problems: string[]): void {
    this.skipped.push({ folder, problems });
    this.log.warn(`Expert "${folder}" was skipped:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  get(id: string): LoadedExpert | null {
    return this.loaded.get(id) ?? null;
  }

  original(id: string): ExpertOriginal | null {
    return this.originals.get(id) ?? null;
  }

  all(): LoadedExpert[] {
    return [...this.loaded.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }
}
