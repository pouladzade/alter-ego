import type { LimitTarget, LimitValues } from '@alter-ego/shared';
import { formatMinor } from './money';

/** What an effect does, as the start of a sentence. */
export const EFFECT_VERB: Record<LimitTarget, string> = {
  observe: 'Looks things up',
  draft: 'Prepares drafts',
  local_write: 'Changes your files',
  local_exec: 'Runs ordinary commands',
  local_privileged: 'Runs commands as administrator',
  communicate: 'Sends messages',
  submit: 'Sends applications and forms',
  publish: 'Posts in public',
  pay: 'Spends money',
  disclose: 'Hands over documents',
  delete: 'Deletes things for good',
  commit: 'Signs or accepts contracts',
  outgoing: 'Takes outgoing actions',
};

/** A short name for a row on the limits page. */
export const EFFECT_LABEL: Record<LimitTarget, string> = {
  observe: 'Look things up',
  draft: 'Prepare drafts',
  local_write: 'Change your files',
  local_exec: 'Run ordinary commands',
  local_privileged: 'Run commands as administrator',
  communicate: 'Send messages',
  submit: 'Send applications and forms',
  publish: 'Post in public',
  pay: 'Spend money',
  disclose: 'Hand over documents',
  delete: 'Delete for good',
  commit: 'Sign or accept contracts',
  outgoing: 'All outgoing actions, all experts together',
};

function seconds(value: number): string {
  if (value % 60 === 0 && value >= 60) {
    const minutes = value / 60;
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${value} second${value === 1 ? '' : 's'}`;
}

/** The conditions of a rule, as short phrases. */
function conditions(target: LimitTarget, values: LimitValues): string[] {
  const parts: string[] = [];
  const unit = target === 'outgoing' ? ' outgoing actions' : '';
  if (values.perDay !== undefined) {
    parts.push(`at most ${values.perDay}${unit} a day`);
  }
  if (values.perMonth !== undefined) {
    parts.push(`at most ${values.perMonth}${unit} a month`);
  }
  if (values.minSecondsBetween !== undefined && values.minSecondsBetween > 0) {
    parts.push(`${seconds(values.minSecondsBetween)} apart`);
  }
  if (values.breakAfter !== undefined) {
    parts.push(
      `a break of ${seconds(values.breakAfter.minutes * 60)} after ${values.breakAfter.count} in a row`,
    );
  }
  const money = values.money;
  if (money !== undefined) {
    if (money.perAction !== undefined) {
      parts.push(`up to ${formatMinor(money.perAction, money.currency)} each time`);
    }
    if (money.perDay !== undefined) {
      parts.push(`at most ${formatMinor(money.perDay, money.currency)} a day`);
    }
    if (money.perMonth !== undefined) {
      parts.push(`at most ${formatMinor(money.perMonth, money.currency)} a month`);
    }
  }
  if (values.sites !== undefined) {
    parts.push(values.sites.length === 0 ? 'on no site' : `only on ${values.sites.join(', ')}`);
  }
  if (values.recipients !== undefined) {
    parts.push(
      values.recipients.length === 0 ? 'to no one' : `only to ${values.recipients.join(', ')}`,
    );
  }
  return parts;
}

/** A rule as one plain sentence, for the limits page. */
export function limitSentence(target: LimitTarget, values: LimitValues): string {
  const verb = EFFECT_VERB[target];
  if (values.mode === 'blocked') {
    return `${verb}: blocked.`;
  }
  if (values.mode === 'ask' || target === 'commit') {
    return `${verb}: asks every time.`;
  }
  const parts = conditions(target, values);
  const detail = parts.length === 0 ? '' : `, ${parts.join(', ')}`;
  return `${verb} alone${detail}. Otherwise it asks.`;
}
