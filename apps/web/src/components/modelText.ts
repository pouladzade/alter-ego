import type { ModelChoice, ModelsView } from '@alter-ego/shared';

/** The name of a model; one that is no longer offered keeps its id. */
export function modelName(view: Pick<ModelsView, 'models'>, id: string): string {
  return view.models.find((m) => m.id === id)?.name ?? id;
}

/** How the clone is connected, in a sentence, and whether the owner has to do something. */
export function loginText(view: Pick<ModelsView, 'login' | 'plan'>): {
  text: string;
  problem: boolean;
} {
  switch (view.login) {
    case 'subscription':
      return {
        text: `Uses the Claude Code on this computer with your subscription${
          view.plan === null ? '' : ` (${view.plan})`
        }. No API key is needed.`,
        problem: false,
      };
    case 'api_key':
      return {
        text: 'Claude Code is signed in with an API key, which costs money for every use. Run "claude" in a terminal and sign in with your subscription.',
        problem: true,
      };
    case 'signed_out':
      return {
        text: 'Claude Code is signed out. Run "claude" in a terminal and sign in with your subscription.',
        problem: true,
      };
    case 'missing':
      return { text: 'Claude Code was not found on this computer.', problem: true };
    default:
      return { text: 'Claude Code did not answer. Try again in a moment.', problem: true };
  }
}

/** The choice with one expert changed; `null` means the same model as all experts. */
export function withExpert(choice: ModelChoice, expert: string, model: string | null): ModelChoice {
  const others = Object.entries(choice.each).filter(([id]) => id !== expert);
  return {
    ...choice,
    each: Object.fromEntries(model === null ? others : [...others, [expert, model]]),
  };
}
