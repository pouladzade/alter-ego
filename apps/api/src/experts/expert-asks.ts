import type { ExpertManifest, LimitValues } from '@alter-ego/shared';
import { EFFECT_LABEL } from './limit-text';
import { isStricter } from './limit-evaluator';

/** Everything an expert asks for, as one line each. The owner sees it before installing. */
export function asksOf(manifest: ExpertManifest): string[] {
  const lines = new Set<string>();
  for (const site of manifest.sites) lines.add(`open ${site}`);
  for (const task of manifest.tasks) {
    for (const effect of task.effects) {
      if (effect !== 'observe') lines.add(lower(EFFECT_LABEL[effect]));
    }
    if (task.follow !== undefined) {
      lines.add(`open any website the link of a task leads to, and act there (${task.title})`);
    }
    for (const upload of task.uploads) {
      lines.add(`give away a file you choose: ${words(upload.slice('settings.'.length))}`);
    }
    if (task.writes === 'own_words') lines.add(`write in its own words (${task.title})`);
  }
  for (const action of manifest.final_actions) lines.add(`press "${action.name}"`);
  for (const fact of manifest.needs.facts) lines.add(`know about you: ${words(fact)}`);
  for (const group of manifest.needs.documents) lines.add(`read your documents: ${words(group)}`);
  for (const item of manifest.needs.vault) lines.add(`ask for a secret: ${words(item)}`);
  return [...lines];
}

/** What a new version asks for that the one before did not, including looser suggested limits. */
export function newAsks(before: ExpertManifest, after: ExpertManifest): string[] {
  const known = new Set(asksOf(before));
  const more = asksOf(after).filter((line) => !known.has(line));
  for (const { effect, ...old } of before.suggested_limits) {
    const now = after.suggested_limits.find((s) => s.effect === effect);
    const values: LimitValues = now ? withoutEffect(now) : { mode: 'alone' };
    if (isStricter(old, values)) {
      more.push(`${lower(EFFECT_LABEL[effect])} more often or more freely than before`);
    }
  }
  return more;
}

function withoutEffect(suggestion: ExpertManifest['suggested_limits'][number]): LimitValues {
  const values: Record<string, unknown> = { ...suggestion };
  delete values['effect'];
  return values as LimitValues;
}

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const words = (name: string): string => name.replace(/[_-]/g, ' ');
