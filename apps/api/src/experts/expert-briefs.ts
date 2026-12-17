import { Inject, Injectable } from '@nestjs/common';
import type { AgentTask, ExpertField } from '@alter-ego/shared';
import { ExpertRepository, VaultRepository, VaultStore } from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import { ExpertRegistry, defaultExpertSources } from './expert-registry';
import { inputOfTask, taskOf } from './task-map';
import { chosenFiles } from './chosen-files';
import type { TaskFile } from '../agent/agent-session';

export interface BriefField {
  label: string;
  value: unknown;
}

/** Everything the agent is told about one task, taken from the expert's files. */
export interface TaskBrief {
  expert: string;
  /** The expert's own instructions.md. */
  instructions: string;
  /** The only websites of this expert. */
  sites: string[];
  /** The task starts at a link and may go where that leads. */
  follows: boolean;
  title: string;
  /** What must be true before the task may be reported as done. */
  confirm: string;
  input: BriefField[];
  /** The owner's settings for this expert; only what the owner has set. */
  settings: BriefField[];
  /** Field names of the result, with their titles. */
  result: { name: string; label: string; shape: string }[];
  /** The owner's rules in words: for everyone first, then for this expert. */
  rules: string[];
  /** Whether the expert asks for facts about the owner. */
  usesProfile: boolean;
}

function labelled(schema: ExpertField | null, values: Record<string, unknown>): BriefField[] {
  return Object.entries(schema?.properties ?? {}).flatMap(([name, field]) => {
    const value = values[name];
    // A chosen document is an id here; the task gets the file itself.
    const empty =
      field.view === 'document' || value === undefined || value === null || value === '';
    return empty || (Array.isArray(value) && value.length === 0)
      ? []
      : [{ label: field.title ?? name, value }];
  });
}

/** The form of a result value in words, so a list comes back as a list. */
function shapeOf(field: ExpertField): string {
  if (field.type === 'array') {
    const parts = Object.keys(field.items?.properties ?? {});
    return parts.length > 0
      ? `a JSON list of objects, each with ${parts.join(', ')}`
      : 'a JSON list of texts';
  }
  return field.type === 'string' ? 'text' : field.type;
}

/** Turns a queued task into the words of its expert. No expert is named here. */
@Injectable()
export class ExpertBriefs {
  constructor(
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(VaultRepository) private readonly vault: VaultRepository,
    @Inject(VaultStore) private readonly store: Pick<VaultStore, 'openBlob'>,
  ) {}

  /** The files the owner chose for this task, read now. Throws when one is gone. */
  async files(item: Pick<AgentTask, 'kind' | 'payload'>): Promise<TaskFile[]> {
    const { expert: id, task: taskId } = taskOf(item.kind, item.payload);
    const expert = this.registry.get(id);
    const chosen = expert
      ? chosenFiles(expert, taskId, this.records.getSettings(id) ?? {}, this.vault)
      : [];
    const files: TaskFile[] = [];
    for (const { label, file } of chosen) {
      const content = file ? await this.store.openBlob(file.contentHash) : null;
      if (!file || !content) {
        throw new Error(`the file for "${label}" is not there`);
      }
      if (!files.some((f) => f.name === file.name)) files.push({ name: file.name, label, content });
    }
    return files;
  }

  brief(item: Pick<AgentTask, 'kind' | 'payload'>): TaskBrief {
    const { expert: id, task: taskId } = taskOf(item.kind, item.payload);
    const expert = this.registry.get(id);
    const task = expert?.manifest.tasks.find((t) => t.id === taskId);
    const schemas = expert?.schemas[taskId];
    if (!expert || !task || !schemas) {
      throw new Error('the expert for this task could not be loaded');
    }
    return {
      expert: expert.manifest.name,
      instructions: expert.instructions.trim(),
      sites: expert.manifest.sites,
      follows: task.follow !== undefined,
      title: task.title,
      confirm: task.confirm,
      input: labelled(schemas.input, inputOfTask(item.kind, item.payload)),
      settings: labelled(expert.settings, this.records.getSettings(id) ?? {}),
      result: Object.entries(schemas.result.properties ?? {}).map(([name, field]) => ({
        name,
        label: field.title ?? name,
        shape: shapeOf(field),
      })),
      rules: [...this.records.rulesOf('*'), ...this.records.rulesOf(id)],
      usesProfile: expert.manifest.needs.facts.length > 0,
    };
  }
}

/** The same briefs without the Nest container, for tools and tests. */
export function createExpertBriefs(
  db: DatabaseConnection,
  clock: () => Date,
  store: Pick<VaultStore, 'openBlob'> = { openBlob: () => Promise.resolve(null) },
): ExpertBriefs {
  const records = new ExpertRepository(db);
  const registry = new ExpertRegistry(defaultExpertSources({}), records, clock);
  registry.reload();
  return new ExpertBriefs(registry, records, new VaultRepository(db), store);
}
