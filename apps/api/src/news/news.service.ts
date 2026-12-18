import { Inject, Injectable } from '@nestjs/common';
import type {
  CheckState,
  NewsItem,
  NewsView,
  QuietHours,
  QuietHoursSetting,
} from '@alter-ego/shared';
import {
  DEFAULT_QUIET_HOURS,
  dismissAllNewsInputSchema,
  quietHoursSettingSchema,
} from '@alter-ego/shared';
import type { NewNewsItem, StoredNewsItem } from '@alter-ego/storage';
import {
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  ChecksRepository,
  ScheduleRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound, validation } from '../errors';
import { EXPERT_CLOCK, ExpertRegistry } from '../experts/expert-registry';
import { isOnSites, keyOfAddress, normalizeAddress, showFrom } from './news-core';

const QUIET_HOURS_KEY = 'quiet-hours';
const MAX_ITEMS = 50;
const MAX_TITLE = 200;
const MAX_LINE = 400;

/** What a finished run remembered and what it left out. */
export interface RecordResult {
  added: number;
  skipped: number;
}

function cut(value: unknown, max: number): string {
  const text = typeof value === 'string' ? value : '';
  return text.length <= max ? text : text.slice(0, max);
}

/**
 * The memory of checks and the news it found. Nothing here runs the browser or
 * the model: a run that finished hands over the addresses its gate saw, and this
 * service keeps only items that are new and that those addresses prove.
 */
/**
 * The value that marks new content, used only when it is a full date and time
 * (ISO 8601, cut to the minute). A page shows the same time differently from day
 * to day ("10:30" today, "17 Dec" later); such a value would make old items look
 * new again, so anything else falls back to the address alone.
 */
export function changeStamp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value.trim());
  return match ? `${match[1]}T${match[2]}` : undefined;
}

@Injectable()
export class NewsService {
  constructor(
    @Inject(ChecksRepository) private readonly checks: ChecksRepository,
    @Inject(ScheduleRepository) private readonly schedules: ScheduleRepository,
    @Inject(AgentTaskRepository) private readonly tasks: AgentTaskRepository,
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(AppMetaRepository) private readonly meta: AppMetaRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(EXPERT_CLOCK) private readonly clock: () => Date,
  ) {}

  /** Called when a task that came from a schedule succeeded. Only `news` tasks get remembered. */
  recordFinish(taskId: string, seen: ReadonlySet<string>): RecordResult {
    const schedule = this.schedules.forTask(taskId);
    if (!schedule) {
      return { added: 0, skipped: 0 };
    }
    const task = this.tasks.get(taskId);
    if (!task || task.status !== 'succeeded' || task.result === null) {
      return { added: 0, skipped: 0 };
    }
    const expert = this.registry.get(schedule.expert);
    const definition = expert?.manifest.tasks.find((t) => t.id === schedule.task);
    const news = definition?.news;
    if (!expert || !definition || !news) {
      return { added: 0, skipped: 0 };
    }

    const list = task.result[news.items];
    if (!Array.isArray(list)) {
      this.tasks.markTold([taskId]);
      return { added: 0, skipped: 0 };
    }

    const proved = new Set<string>();
    for (const address of seen) {
      try {
        proved.add(normalizeAddress(address));
      } catch {
        // A link the gate kept that does not parse is not proof of anything.
      }
    }
    const known = this.checks.seenKeys(schedule.id);
    const fresh = new Set<string>();
    const sites = expert.manifest.sites;
    const now = this.clock();
    const foundAt = now.toISOString();
    const showFromAt = showFrom(now, this.quietHours()).toISOString();

    const entries: NewNewsItem[] = [];
    let skipped = 0;
    for (const raw of list) {
      const item = (raw ?? {}) as Record<string, unknown>;
      const address = item[news.address];
      if (typeof address !== 'string') {
        skipped += 1;
        continue;
      }
      let normalized: string;
      try {
        normalized = normalizeAddress(address);
      } catch {
        skipped += 1;
        continue;
      }
      if (!normalized.includes(news.link)) {
        skipped += 1;
        continue;
      }
      if (!isOnSites(normalized, sites)) {
        skipped += 1;
        continue;
      }
      if (!proved.has(normalized)) {
        skipped += 1;
        continue;
      }
      const changes = news.changes === undefined ? undefined : changeStamp(item[news.changes]);
      const key = keyOfAddress(normalized, changes);
      if (known.has(key) || fresh.has(key)) {
        continue;
      }
      fresh.add(key);
      entries.push({
        scheduleId: schedule.id,
        expertId: schedule.expert,
        // The run that found it, so an item leads back to what the browser did.
        taskId,
        title: cut(item[news.title], MAX_TITLE),
        line: cut(news.line === undefined ? undefined : item[news.line], MAX_LINE),
        address: normalized,
        foundAt,
        showFrom: showFromAt,
        key,
      });
    }

    if (entries.length > 0) {
      this.checks.record(entries, foundAt);
    }
    // Results were reported but none could be remembered. Saying "nothing new" here would
    // hide work the check could not prove, so leave the result untold: it still reaches the
    // conversation, and the runner writes a warning with the counts.
    if (entries.length === 0 && skipped > 0) {
      return { added: entries.length, skipped };
    }
    this.tasks.markTold([taskId]);
    return { added: entries.length, skipped };
  }

  /* ------------------------------ owner side ------------------------------ */

  list(ctx: AuthorizationContext): NewsView {
    requireOwner(ctx);
    return { items: this.itemsNow(), checks: this.checksFor() };
  }

  read(ctx: AuthorizationContext, id: string): NewsItem {
    requireOwner(ctx);
    const item = this.checks.get(id);
    if (!item || item.dismissedAt !== null) {
      throw notFound('news item', id);
    }
    return this.describe(item);
  }

  dismiss(ctx: AuthorizationContext, id: string): { dismissed: boolean } {
    requireOwner(ctx);
    if (!this.checks.dismiss(id, this.clock().toISOString())) {
      throw notFound('news item', id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'news.dismissed',
      decision: 'allow',
      targetType: 'news_item',
      targetId: id,
      reason: 'dismissed',
    });
    return { dismissed: true };
  }

  dismissAll(ctx: AuthorizationContext, value: unknown): { dismissed: true } {
    requireOwner(ctx);
    const parsed = dismissAllNewsInputSchema.safeParse(value);
    if (!parsed.success) {
      throw validation('invalid dismiss-all body');
    }
    this.checks.dismissMany(parsed.data.ids, this.clock().toISOString());
    this.audit.record({
      actor: 'owner',
      action: 'news.dismiss_all',
      decision: 'allow',
      targetType: 'news_item',
      targetId: null,
      reason: `dismissed ${parsed.data.ids.length} items`,
    });
    return { dismissed: true };
  }

  quietHoursSetting(ctx: AuthorizationContext): QuietHoursSetting {
    requireOwner(ctx);
    return this.quietHours();
  }

  setQuietHours(ctx: AuthorizationContext, value: unknown): QuietHoursSetting {
    requireOwner(ctx);
    const parsed = quietHoursSettingSchema.safeParse(value);
    if (!parsed.success) {
      throw validation('invalid quiet hours');
    }
    this.meta.set(QUIET_HOURS_KEY, JSON.stringify(parsed.data));
    this.audit.record({
      actor: 'owner',
      action: 'news.quiet_hours',
      decision: 'allow',
      targetType: 'news_settings',
      targetId: null,
      reason: JSON.stringify(parsed.data),
    });
    return parsed.data;
  }

  /* ------------------------------- internals ------------------------------- */

  private itemsNow(): NewsItem[] {
    return this.checks
      .listVisible(this.clock().toISOString(), MAX_ITEMS)
      .map((row) => this.describe(row));
  }

  private describe(row: StoredNewsItem): NewsItem {
    return {
      id: row.id,
      expertId: row.expertId,
      expertName: this.registry.get(row.expertId)?.manifest.name ?? row.expertId,
      title: row.title,
      line: row.line,
      address: row.address,
      foundAt: row.foundAt,
    };
  }

  /** One check per schedule whose task has `news`. */
  private checksFor(): CheckState[] {
    const out: CheckState[] = [];
    for (const schedule of this.schedules.list()) {
      const expert = this.registry.get(schedule.expert);
      const task = expert?.manifest.tasks.find((t) => t.id === schedule.task);
      if (!expert || !task?.news) {
        continue;
      }
      const lastTask = schedule.lastTaskId ? this.tasks.get(schedule.lastTaskId) : null;
      out.push({
        scheduleId: schedule.id,
        expertId: schedule.expert,
        expertName: expert.manifest.name,
        taskId: schedule.task,
        taskTitle: task.title,
        lastRunAt: schedule.lastAt,
        lastFailed: lastTask?.status === 'failed',
        missed: schedule.lastNote !== null && /computer was off/i.test(schedule.lastNote),
      });
    }
    return out;
  }

  private quietHours(): QuietHours | null {
    const raw = this.meta.get(QUIET_HOURS_KEY) ?? '';
    try {
      return quietHoursSettingSchema.parse(JSON.parse(raw));
    } catch {
      return DEFAULT_QUIET_HOURS;
    }
  }
}
