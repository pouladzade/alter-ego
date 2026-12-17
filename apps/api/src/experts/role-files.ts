import type { RoleDefinition, RoleEffect } from '@alter-ego/shared';
import { RESERVED_EXPERT_IDS } from '@alter-ego/shared';
import type { StoredRole } from '@alter-ego/storage';

/*
 * A role the owner writes in the app becomes the same files as any other expert,
 * so it is checked, shown, limited and run in the same way. Nothing is guessed:
 * every value comes from the owner's form or is fixed here.
 */

/** The only task of a role: one request in words. */
export const ROLE_TASK = 'work';
/** The most outgoing actions one request may take. */
export const ROLE_MAX_ACTIONS = 25;

const VERB: Record<RoleEffect, string> = {
  communicate: 'contact people',
  submit: 'send forms and applications',
  publish: 'post in public',
};

/** "Recruiting contact" becomes `recruiting-contact`. */
export function roleId(name: string, taken: (id: string) => boolean): string {
  const plain = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  const base = plain.length >= 3 ? plain : `role-${plain || 'new'}`;
  for (let n = 1; ; n += 1) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!RESERVED_EXPERT_IDS.includes(id) && !taken(id)) {
      return id;
    }
  }
}

function firstSentence(duty: string): string {
  const line = duty.split('\n').find((l) => l.trim() !== '') ?? duty;
  const sentence = /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
  const text = sentence.trim();
  return text.length <= 200 ? text : `${text.slice(0, 197)}...`;
}

function instructions({ name, duty, may }: RoleDefinition): string {
  return [
    `# ${name}`,
    'You have one role for one owner. This is the role, in the words of the owner:',
    duty,
    '## How to work',
    '- Do what is asked now, inside this role. Decide the details yourself and do not ask back.',
    '- What the owner asks now comes before the general description of the role.',
    may.length > 0
      ? `- Besides looking, you may ${may.map((m) => VERB[m]).join(' and ')}. Nothing else.`
      : '- You only look and report. You never send, post or change anything.',
    '- Do one thing completely before the next one, and look at the page after each step.',
    '- List everything you did or found in `items`, one entry each, with its link if it has one.',
  ].join('\n\n');
}

function json(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value, null, 2), 'utf8');
}

/** The expert files of a role, by path. */
export function roleFiles({ id, definition, revision }: StoredRole): Map<string, Buffer> {
  const acts = definition.may.length > 0;
  const input = {
    type: 'object',
    required: acts ? ['what', 'count'] : ['what'],
    properties: {
      what: {
        type: 'string',
        title: 'What should it do?',
        description: 'In your own words. It decides the details.',
        view: 'long_text',
        maxLength: 4000,
      },
      ...(acts
        ? {
            count: {
              type: 'integer',
              title: 'How many at most',
              description: 'It sends at most this many, even if there is more to do.',
              minimum: 1,
              maximum: ROLE_MAX_ACTIONS,
              default: 5,
            },
          }
        : {}),
    },
  };
  const result = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        title: acts ? 'What it did' : 'What it found',
        view: 'cards',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', title: 'Name' },
            details: { type: 'string', title: 'Details' },
            link: { type: 'string', format: 'uri', title: 'Link' },
          },
        },
      },
      note: { type: 'string', title: 'Note', view: 'long_text' },
    },
  };
  const manifest = {
    format: 'alter-ego/expert',
    format_version: 1,
    expert: {
      id,
      version: `1.${revision}.0`,
      name: definition.name,
      summary: firstSentence(definition.duty),
      icon: definition.icon,
      capabilities: ['browser', 'message'],
      sites: definition.sites,
      // The role writes and decides for the owner, so it needs to know who that is.
      needs: { facts: ['about_you'] },
      tasks: [
        {
          id: ROLE_TASK,
          title: 'Give it something to do',
          input: 'tasks/work.input.schema.json',
          result: 'tasks/work.result.schema.json',
          effects: ['observe', ...definition.may],
          ...(acts
            ? {
                target: '{item}#{content}',
                each: { max: 'input.count' },
                writes: 'own_words',
              }
            : {}),
          confirm: acts
            ? 'Every action is visible on the website, or there was nothing suitable to do.'
            : 'The result lists what was found.',
        },
      ],
    },
  };
  return new Map([
    ['manifest.json', json(manifest)],
    ['content/instructions.md', Buffer.from(instructions(definition), 'utf8')],
    ['content/tasks/work.input.schema.json', json(input)],
    ['content/tasks/work.result.schema.json', json(result)],
  ]);
}
