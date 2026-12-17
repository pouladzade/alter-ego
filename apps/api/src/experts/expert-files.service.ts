import { Inject, Injectable } from '@nestjs/common';
import type {
  ExpertCheck,
  ExpertFiles,
  ExpertPage,
  ExpertSourceInput,
  ExpertSummary,
  ExpertTextFile,
} from '@alter-ego/shared';
import { RESERVED_EXPERT_IDS } from '@alter-ego/shared';
import { AuditRepository, ExpertRepository, LimitRuleRepository } from '@alter-ego/storage';
import { AgentService } from '../agent/agent.service';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { conflict, notFound, validation } from '../errors';
import { checkFiles, packExpert, unpackExpert, withoutTopFolder } from './expert-archive';
import { asksOf, newAsks } from './expert-asks';
import { loadExpertFiles } from './expert-loader';
import type { LoadedExpert } from './expert-loader';
import { EXPERT_CLOCK, ExpertRegistry } from './expert-registry';
import type { ExpertOriginal } from './expert-registry';
import { ExpertsService } from './experts.service';
import { roleId } from './role-files';
import { canCarryOut } from './task-plan';

interface Read {
  check: ExpertCheck;
  files: Map<string, Buffer>;
  expert: LoadedExpert | null;
}

/**
 * The expert file in the owner's hands: look at it, install one, change it, go back, copy it.
 * Only the owner's pages use this; the chat and the agent have no tool for it.
 */
@Injectable()
export class ExpertFilesService {
  constructor(
    @Inject(ExpertsService) private readonly experts: ExpertsService,
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(LimitRuleRepository) private readonly rules: LimitRuleRepository,
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(EXPERT_CLOCK) private readonly clock: () => Date,
  ) {}

  files(ctx: AuthorizationContext, id: string): ExpertFiles {
    requireOwner(ctx);
    const { origin, files } = this.require(id);
    return {
      id,
      origin,
      files: asText(files),
      canGoBack: origin === 'own' && this.records.packageCount(id) > 1,
    };
  }

  download(ctx: AuthorizationContext, id: string): Buffer {
    requireOwner(ctx);
    return packExpert(this.require(id).files);
  }

  /** Says what the file is and what is wrong with it. Changes nothing. */
  check(ctx: AuthorizationContext, source: ExpertSourceInput, id?: string): ExpertCheck {
    requireOwner(ctx);
    return this.read(source, id).check;
  }

  /** A new expert starts switched off. One with the same id becomes its next version. */
  install(ctx: AuthorizationContext, source: ExpertSourceInput, accept: boolean): ExpertPage {
    requireOwner(ctx);
    return this.keep(ctx, this.read(source), accept, 'expert.installed');
  }

  change(
    ctx: AuthorizationContext,
    id: string,
    source: ExpertSourceInput,
    accept: boolean,
  ): ExpertPage {
    requireOwner(ctx);
    this.requireOwn(id);
    return this.keep(ctx, this.read(source, id), accept, 'expert.changed');
  }

  /** Back to the state before the last change. */
  goBack(ctx: AuthorizationContext, id: string): ExpertPage {
    requireOwner(ctx);
    const { files } = this.requireOwn(id);
    this.requireIdle(ctx, id);
    if (this.records.packageCount(id) < 2) {
      throw conflict('there is no earlier version');
    }
    this.records.dropNewestPackage(id);
    this.registry.reload();
    if (!this.registry.get(id)) {
      this.records.savePackage(id, packExpert(files), this.clock().toISOString());
      this.registry.reload();
      throw conflict('the earlier version does not work with this version of the app');
    }
    this.record('expert.went_back', id);
    return this.experts.page(ctx, id);
  }

  remove(ctx: AuthorizationContext, id: string): ExpertSummary[] {
    requireOwner(ctx);
    this.requireOwn(id);
    this.requireIdle(ctx, id);
    this.agent.cancelQueuedOf(ctx, id);
    this.records.setOn(id, false, this.clock().toISOString());
    this.records.removePackages(id);
    this.registry.reload();
    this.record('expert.removed', id);
    return this.experts.list(ctx);
  }

  /** Any expert can become the start of an own one, with its own name, page and limits. */
  copy(ctx: AuthorizationContext, id: string, name: string): ExpertPage {
    requireOwner(ctx);
    const { files } = this.require(id);
    const own = roleId(
      name,
      (wanted) => this.registry.get(wanted) !== null || this.records.get(wanted) !== null,
    );
    const manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '{}') as {
      expert: Record<string, unknown>;
    };
    const text = JSON.stringify(
      { ...manifest, expert: { ...manifest.expert, id: own, version: '1.0.0', name } },
      null,
      2,
    );
    const copied = new Map(files).set('manifest.json', Buffer.from(`${text}\n`, 'utf8'));
    return this.keep(ctx, this.read({ files: asText(copied) }), true, 'expert.copied');
  }

  /* -------------------------------- internals ------------------------------- */

  private require(id: string): ExpertOriginal {
    const original = this.registry.original(id);
    if (!original) {
      throw notFound('expert', id);
    }
    return original;
  }

  private requireOwn(id: string): ExpertOriginal {
    const original = this.require(id);
    if (original.origin !== 'own') {
      throw conflict('these files cannot be changed here; make your own copy and change that');
    }
    return original;
  }

  /** The gate works from the files, so they stay as they are while a task runs. */
  private requireIdle(ctx: AuthorizationContext, id: string): void {
    if (this.experts.page(ctx, id).expert.running > 0) {
      throw conflict('a task of this expert is running; wait for it or stop it first');
    }
  }

  private read(source: ExpertSourceInput, id?: string): Read {
    const { files, problems } =
      'archive' in source
        ? unpackExpert(Buffer.from(source.archive, 'base64'))
        : fromText(source.files);
    const loaded = loadExpertFiles(files, problems);
    const empty = { files: asText(files), about: null, replaces: null, newAsks: [] };
    if (!loaded.ok) {
      // Not an expert file at all: that one sentence is enough.
      const wrong = files.size === 0 ? problems : loaded.problems;
      return { check: { ...empty, problems: wrong }, files, expert: null };
    }
    const { manifest } = loaded.expert;
    const origin = this.registry.original(manifest.id)?.origin ?? null;
    const before = origin === 'own' ? this.registry.get(manifest.id) : null;
    const wrong = idProblem(manifest.id, id, origin);
    return {
      files,
      expert: wrong ? null : loaded.expert,
      check: {
        problems: wrong ? [wrong] : [],
        files: asText(files),
        about: {
          id: manifest.id,
          version: manifest.version,
          name: manifest.name,
          summary: manifest.summary,
          icon: manifest.icon,
          asks: asksOf(manifest),
          notYet: manifest.tasks.filter((t) => !canCarryOut(manifest, t)).map((t) => t.title),
        },
        replaces: before?.manifest.version ?? null,
        newAsks: before ? newAsks(before.manifest, manifest) : [],
      },
    };
  }

  private keep(
    ctx: AuthorizationContext,
    { check, files, expert }: Read,
    accept: boolean,
    action: string,
  ): ExpertPage {
    if (!expert) {
      throw validation(`this expert cannot be used: ${check.problems.join('; ')}`);
    }
    const { id } = expert.manifest;
    const current = this.registry.get(id);
    if (current) {
      if (current.contentHash === expert.contentHash) {
        return this.experts.page(ctx, id);
      }
      this.requireIdle(ctx, id);
    }
    if (check.newAsks.length > 0 && !accept) {
      throw conflict(`this version also wants to: ${check.newAsks.join('; ')}`);
    }
    const at = this.clock().toISOString();
    this.records.ensure(id, false, at);
    if (this.records.packageCount(id) === 0) {
      // An id can be used again after a removal; limits given to another expert do not carry over.
      for (const { rule } of this.rules.forExpert(id)) {
        if (rule.expert === id) this.rules.remove(id, rule.effect);
      }
    }
    this.records.savePackage(id, packExpert(files), at);
    this.registry.reload();
    this.record(action, id, `${expert.manifest.version} ${expert.contentHash}`);
    return this.experts.page(ctx, id);
  }

  private record(action: string, id: string, reason = ''): void {
    this.audit.record({
      actor: 'owner',
      action,
      decision: 'allow',
      targetType: 'expert',
      targetId: id,
      reason,
    });
  }
}

function idProblem(id: string, editing: string | undefined, origin: string | null): string | null {
  if (editing !== undefined) {
    return id === editing
      ? null
      : `manifest.json: the id must stay "${editing}". Make a copy to get another expert`;
  }
  if (RESERVED_EXPERT_IDS.includes(id)) {
    return `manifest.json: the id "${id}" is used by the app itself. Choose another one`;
  }
  return origin !== null && origin !== 'own'
    ? `manifest.json: the id "${id}" belongs to an expert you already have. Choose another one`
    : null;
}

function asText(files: Map<string, Buffer>): ExpertTextFile[] {
  return [...files]
    .map(([path, bytes]) => ({ path, text: bytes.toString('utf8') }))
    .sort((a, b) =>
      a.path === 'manifest.json' ? -1 : b.path === 'manifest.json' ? 1 : a.path < b.path ? -1 : 1,
    );
}

function fromText(list: readonly ExpertTextFile[]): {
  files: Map<string, Buffer>;
  problems: string[];
} {
  const files = withoutTopFolder(
    new Map(list.map(({ path, text }) => [path, Buffer.from(text, 'utf8')])),
  );
  const twice = files.size < list.length ? ['a file is in the list twice'] : [];
  return { files, problems: [...twice, ...checkFiles(files)] };
}
