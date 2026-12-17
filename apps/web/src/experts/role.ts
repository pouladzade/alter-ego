import type { RoleDefinition, RoleEffect } from '@alter-ego/shared';
import { roleDefinitionSchema } from '@alter-ego/shared';

/** The role form as the owner types it. */
export interface RoleDraft {
  name: string;
  duty: string;
  /** One website per line, in any form the owner likes. */
  sites: string;
  may: RoleEffect[];
  mode: RoleDefinition['mode'];
  perDay: string;
  icon: RoleDefinition['icon'];
}

export const EMPTY_ROLE: RoleDraft = {
  name: '',
  duty: '',
  sites: '',
  may: [],
  mode: 'alone',
  perDay: '10',
  icon: 'tool',
};

export function roleDraft(role: RoleDefinition): RoleDraft {
  return { ...role, sites: role.sites.join('\n'), perDay: String(role.perDay) };
}

/** `https://www.linkedin.com/in/me` and `LinkedIn.com` both become a plain host name. */
export function hostsOf(text: string): string[] {
  const hosts = text
    .split(/[\s,;]+/)
    .map((part) =>
      part
        .trim()
        .toLowerCase()
        .replace(/^[a-z]+:\/\//, '')
        .replace(/[/?#:].*$/, ''),
    )
    .filter((host) => host !== '');
  return [...new Set(hosts)];
}

export type RoleField = 'name' | 'duty' | 'sites' | 'perDay';

const MESSAGE: Record<RoleField, string> = {
  name: 'Give it a name of at most 60 characters.',
  duty: 'Say what it is responsible for.',
  sites: 'Name at least one website, such as www.linkedin.com.',
  perDay: 'A number from 1 to 500.',
};

export function toRole(draft: RoleDraft): {
  role: RoleDefinition | null;
  errors: Partial<Record<RoleField, string>>;
} {
  const parsed = roleDefinitionSchema.safeParse({
    ...draft,
    sites: hostsOf(draft.sites),
    perDay: draft.perDay.trim() === '' ? Number.NaN : Number(draft.perDay),
  });
  if (parsed.success) {
    return { role: parsed.data, errors: {} };
  }
  const errors: Partial<Record<RoleField, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0]);
    if (field in MESSAGE) errors[field as RoleField] = MESSAGE[field as RoleField];
  }
  return { role: null, errors };
}
