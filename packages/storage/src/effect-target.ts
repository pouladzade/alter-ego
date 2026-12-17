import { createHash } from 'node:crypto';
import type { AgentTaskKind } from '@alter-ego/shared';

/** What makes an outgoing action "the same one again". */
export interface EffectTarget {
  /** Equal keys mean the same action; it is never done twice. */
  key: string;
  site: string;
  contentHash: string;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function field(payload: Record<string, unknown>, name: string): string {
  const value = payload[name];
  return typeof value === 'string' ? value : '';
}

/** The numeric job id in a LinkedIn address, in any of the forms the site uses. */
export function linkedinJobId(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const inPath = /\/jobs\/view\/(?:[^/]*-)?(\d+)(?:\/|$)/.exec(url.pathname)?.[1];
  if (inPath !== undefined) {
    return inPath;
  }
  const inQuery = url.searchParams.get('currentJobId');
  return inQuery !== null && /^\d+$/.test(inQuery) ? inQuery : null;
}

/**
 * The target of a task's outgoing action, or null when the task only reads.
 * A job is identified by its id, an email by recipient, subject and text: two
 * different emails to one person are fine, the identical one is not.
 */
export function effectTarget(
  kind: AgentTaskKind,
  payload: Record<string, unknown>,
): EffectTarget | null {
  if (kind === 'linkedin_apply') {
    const address = field(payload, 'jobUrl');
    const id = linkedinJobId(address);
    const url = new URL(address);
    return {
      key: id === null ? `linkedin:page:${url.pathname}${url.search}` : `linkedin:job:${id}`,
      site: 'linkedin.com',
      contentHash: sha256(JSON.stringify(payload['answers'] ?? {})),
    };
  }
  if (kind === 'gmail_send') {
    const to = field(payload, 'to').trim().toLowerCase();
    const contentHash = sha256(
      JSON.stringify([to, field(payload, 'subject').trim(), field(payload, 'body').trim()]),
    );
    return { key: `email:${contentHash}`, site: 'mail.google.com', contentHash };
  }
  return null;
}
