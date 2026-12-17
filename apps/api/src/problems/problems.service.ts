import { Inject, Injectable } from '@nestjs/common';
import type { PageProblem, ProblemSource, ProblemView } from '@alter-ego/shared';
import { AgentEventRepository, AppMetaRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { clean, kindOf } from './clean';
import { ProblemLog } from './problem-log';

const SEEN_KEY = 'problems_seen_at';
const DAYS_SHOWN = 14;
const MAX_SHOWN = 100;
/** A page that fails in a loop must not fill the file. */
const MAX_FROM_PAGE_PER_MINUTE = 30;
/** Work the owner stopped is not a problem. */
const WANTED = /stop(ped|_requested)? (by|requested by) the owner/i;

interface Entry {
  at: string;
  source: ProblemSource;
  message: string;
  detail: string | null;
  where: string | null;
}

/** One list of everything that went wrong, the same problem only once. */
@Injectable()
export class ProblemsService {
  private minute = { start: 0, count: 0 };

  constructor(
    @Inject(ProblemLog) private readonly log: ProblemLog,
    @Inject(AgentEventRepository) private readonly events: AgentEventRepository,
    @Inject(AppMetaRepository) private readonly meta: AppMetaRepository,
  ) {}

  list(ctx: AuthorizationContext): ProblemView[] {
    requireOwner(ctx);
    const since = new Date(Date.now() - DAYS_SHOWN * 86_400_000).toISOString();
    const seen = this.meta.get(SEEN_KEY) ?? '';
    const fromAgent: Entry[] = this.events
      .errorsSince(since, 1000)
      .filter((event) => !WANTED.test(event.text))
      .map(({ at, text, taskId }) => ({
        at,
        source: 'agent',
        message: clean(text, 1000),
        detail: null,
        where: taskId === null ? null : `task ${taskId}`,
      }));
    const all = [...this.log.read().filter((p) => p.at >= since), ...fromAgent].sort((a, b) =>
      a.at.localeCompare(b.at),
    );
    const groups = new Map<string, ProblemView>();
    for (const entry of all) {
      const id = `${entry.source}:${kindOf(entry.message)}`;
      const before = groups.get(id);
      // The newest one is shown; it is the one that can still be looked into.
      groups.set(id, {
        ...entry,
        id,
        count: (before?.count ?? 0) + 1,
        firstAt: before?.firstAt ?? entry.at,
        lastAt: entry.at,
        fresh: entry.at > seen,
      });
    }
    return [...groups.values()]
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
      .slice(0, MAX_SHOWN);
  }

  markSeen(ctx: AuthorizationContext): ProblemView[] {
    requireOwner(ctx);
    this.meta.set(SEEN_KEY, new Date().toISOString());
    return this.list(ctx);
  }

  fromPage(ctx: AuthorizationContext, problem: PageProblem): void {
    requireOwner(ctx);
    const now = Date.now();
    if (now - this.minute.start > 60_000) this.minute = { start: now, count: 0 };
    this.minute.count += 1;
    if (this.minute.count <= MAX_FROM_PAGE_PER_MINUTE) this.log.add('page', problem);
  }
}
