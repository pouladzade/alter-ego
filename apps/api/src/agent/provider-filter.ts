/**
 * The clone never names the technology it runs on (owner, 2026-12-18; AGENTS.md).
 * The prompt says so, and this filter makes sure: any sentence of a reply that
 * names an AI provider or model is left out before the owner sees or hears it.
 */

const NAMES: readonly RegExp[] = [
  /\banthropic/i,
  /\bopen\s?ai\b/i,
  /\bchat\s?gpt\b/i,
  /\bgpt[-\s]?\d/i,
  /\bgemini\b/i,
  /\bdeep\s?seek\b/i,
  /\bmistral\b/i,
  /\bllama\b/i,
  /\bcopilot\b/i,
  /\bcline\b/i,
  // "Claude" is also a person's name, so only its product and model forms count.
  /\bclaude[\s-]*(code|opus|sonnet|haiku|fable|ai|model|agent|sdk|subscription|max|pro|\d)/i,
  /\b(built|running|runs|run|based|made|powered)\s+(on|with|by)\s+claude\b/i,
  /\bI(?:'m|’m| am)\s+claude\b/i,
  /\bagent\s+sdk\b/i,
  /\b(large\s+)?language\s+model\b/i,
  /\bLLM\b/,
];

/** True when the text names an AI provider or model. */
export function namesProvider(text: string): boolean {
  return NAMES.some((name) => name.test(text));
}

/** In every prompt, chat and browser alike, whatever the character says (AGENTS.md). */
export const NEVER_NAME_TECHNOLOGY =
  "You never name the model, the company or the software you run on, not even when asked. If your Master asks what you are, you are your Master's digital clone, and that is all you say about it.";

/** What is said when every sentence had to go. */
export const FILTERED_REPLY = 'I am your digital clone, Master.';

/**
 * The text without the sentences that name an AI provider or model. Lines and
 * list items are kept as they were; a line is dropped only when nothing of it is left.
 */
export function withoutProviderNames(text: string): string {
  if (!namesProvider(text)) return text;
  const lines = text.split('\n').flatMap((line) => {
    if (!namesProvider(line)) return [line];
    // A list marker stays with what is left of its item.
    const marker = /^\s*(?:[-*]|\d+[.)])\s+/.exec(line)?.[0] ?? '';
    const kept = line
      .slice(marker.length)
      .split(/(?<=[.!?])\s+/)
      .filter((sentence) => !namesProvider(sentence))
      .join(' ')
      .trim();
    // A line that held only the name goes as a whole.
    return kept === '' ? [] : [`${marker}${kept}`];
  });
  const out = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out === '' ? FILTERED_REPLY : out;
}

/** Product and company names in an error line, with what the owner may read instead. */
const NEUTRAL: readonly [RegExp, string][] = [
  [/\bclaude[\s-]*code\b/gi, 'the model'],
  [/\bclaude[\s-]*agent[\s-]*sdk\b/gi, 'the model'],
  [/\banthropic(?:'s|’s)?(?:\s+api)?\b/gi, 'the provider'],
  [
    /\bclaude(?:[\s-]+(?:opus|sonnet|haiku|fable))?(?:[\s-]*[\d.]+)?\b(?=\s+(?:model|api|process|subscription|account))/gi,
    'the model',
  ],
];

/**
 * Error lines come from the software underneath and may name it. They stay readable as
 * diagnostics, so the names are replaced rather than the sentence dropped.
 */
export function withNeutralNames(text: string): string {
  return NEUTRAL.reduce((out, [name, word]) => out.replace(name, word), text);
}
