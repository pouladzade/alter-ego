import { z } from 'zod';
import type { ExpertField, ExpertPage, RoleDefinition } from '@alter-ego/shared';
import { expertIconSchema, roleDefinitionSchema, roleEffectSchema } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { ExpertsService } from '../experts/experts.service';
import type { ToolSpec } from './assistant-tools';

/** The services the expert tools call: the same ones the expert pages use. */
export type ExpertsForChat = Pick<
  ExpertsService,
  | 'list'
  | 'page'
  | 'start'
  | 'saveRules'
  | 'generalRules'
  | 'saveGeneralRules'
  | 'createRole'
  | 'changeRole'
  | 'canStart'
>;

function formOf(schema: ExpertField): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([name, field]) => [
      name,
      {
        type: field.type,
        title: field.title,
        about: field.description,
        required: schema.required?.includes(name) ?? false,
        choices: field.enum,
        default: field.default,
        maximum: field.maximum,
      },
    ]),
  );
}

function described(page: ExpertPage): Record<string, unknown> {
  return {
    expert: page.expert.id,
    name: page.expert.name,
    does: page.expert.summary,
    on: page.expert.on,
    madeByOwner: page.role !== null,
    websites: page.permissions.sites,
    tasks: page.tasks.map((t) => ({ task: t.id, title: t.title, input: formOf(t.input) })),
    limits: page.limits.map((l) => `${l.label}: ${l.sentence} Used today: ${l.used.today}.`),
    rules: page.rules.own,
  };
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Tools for using experts, writing down rules and making roles. */
export function buildExpertTools(ctx: AuthorizationContext, experts: ExpertsForChat): ToolSpec[] {
  const all = (): ExpertPage[] => experts.list(ctx).map((e) => experts.page(ctx, e.id));
  return [
    {
      name: 'list_experts',
      description:
        'Everything the clone can do: each expert or role with its tasks, the form of each task, its limits and rules. Read this before saying that something is not possible.',
      shape: {},
      run: () => ({ experts: all().map(described), rulesForAll: experts.generalRules(ctx).rules }),
    },
    {
      name: 'start_task',
      writes: true,
      description:
        'Queue a task of any expert. Take expert, task and the fields of input from list_experts. Choose the input yourself from what the owner asked; do not ask back for details. Afterwards call start_runner if it should happen now.',
      shape: {
        expert: z.string(),
        task: z.string(),
        input: z.record(z.string(), z.unknown()),
      },
      run: (args) => {
        const expert = text(args['expert']);
        const task = text(args['task']);
        if (!experts.canStart(ctx, expert, task, 'chat')) {
          throw new Error('the owner starts this task on the page of the expert, not in the chat');
        }
        const input = (args['input'] ?? {}) as Record<string, unknown>;
        const queued = experts.start(ctx, expert, task, input);
        return { id: queued.id, status: queued.status, expert, task, input };
      },
    },
    {
      name: 'add_rule',
      writes: true,
      description:
        'Write down a rule of the owner in plain words, such as "never contact my employer". With expert it holds for that one; without, for every expert and for you. Keep the words of the owner. Rules can be changed or removed only by the owner on the Rules page.',
      shape: { rule: z.string().min(1).max(500), expert: z.string().optional() },
      run: (args) => {
        const rule = text(args['rule']);
        const expert = text(args['expert']);
        const add = (rules: string[]): string[] =>
          rules.includes(rule) ? rules : [...rules, rule].slice(-50);
        return expert === ''
          ? experts.saveGeneralRules(ctx, add(experts.generalRules(ctx).rules))
          : {
              rules: experts.saveRules(ctx, expert, add(experts.page(ctx, expert).rules.own)).rules
                .own,
            };
      },
    },
    {
      name: 'create_role',
      writes: true,
      description:
        'Make a new role when no expert covers what the owner wants regularly. duty is its responsibility and how it should work, in full sentences. sites are host names such as www.linkedin.com. may lists what it may do besides looking: communicate (contact people), submit (send forms), publish (post in public). A role that may act starts switched off: tell the owner to open its page and switch it on.',
      shape: {
        name: z.string().min(1).max(60),
        duty: z.string().min(1).max(6000),
        sites: z.array(z.string()).min(1).max(10),
        may: z.array(roleEffectSchema).default([]),
        perDay: z.number().int().min(1).max(50).default(10),
        icon: expertIconSchema.default('tool'),
      },
      run: (args) => {
        const role = roleDefinitionSchema.parse({ ...args, mode: 'alone' });
        const page = experts.createRole(ctx, role, role.may.length === 0);
        return { ...described(page), page: `#/experts/${page.expert.id}` };
      },
    },
    {
      name: 'change_role',
      writes: true,
      description:
        'Change the responsibility or the name of a role the owner made. Give the full new duty. Websites, abilities and counts are changed only by the owner on the page of the role.',
      shape: {
        expert: z.string(),
        name: z.string().min(1).max(60).optional(),
        duty: z.string().min(1).max(6000).optional(),
      },
      run: (args) => {
        const id = text(args['expert']);
        const role = experts.page(ctx, id).role;
        if (!role) {
          throw new Error('this expert came with the app; add a rule to it instead');
        }
        const next: RoleDefinition = {
          ...role,
          name: text(args['name']) || role.name,
          duty: text(args['duty']) || role.duty,
        };
        return described(experts.changeRole(ctx, id, next, true));
      },
    },
  ];
}
