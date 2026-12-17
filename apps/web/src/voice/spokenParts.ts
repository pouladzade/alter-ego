import { MAX_SPOKEN_CHARS } from '@alter-ego/shared';

/** A part shorter than this is read together with the next one; alone it sounds cut off. */
const SHORT = 25;
/** Later parts may be longer: they are made while the one before is played. */
const COMFORTABLE = 220;

function sentences(text: string, language: string): string[] {
  const found = new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text);
  return Array.from(found, (s) => s.segment.trim()).filter((s) => s !== '');
}

/** Cuts a sentence that is too long for one request, at spaces where there are any. */
function fit(sentence: string): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_SPOKEN_CHARS) {
    const space = rest.lastIndexOf(' ', MAX_SPOKEN_CHARS);
    const end = space > 0 ? space : MAX_SPOKEN_CHARS;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return rest === '' ? parts : [...parts, rest];
}

/**
 * A reply in the parts in which it is spoken. The first one is short, so that the voice
 * starts early; nothing is left out and no sentence is cut that fits into one part.
 */
export function spokenParts(text: string, language: string): string[] {
  const parts: string[] = [];
  for (const sentence of sentences(text, language).flatMap(fit)) {
    const last = parts.at(-1);
    const joined = last === undefined ? sentence : `${last} ${sentence}`;
    const join =
      last !== undefined &&
      joined.length <= MAX_SPOKEN_CHARS &&
      (last.length < SHORT || (parts.length > 1 && joined.length <= COMFORTABLE));
    if (join) parts[parts.length - 1] = joined;
    else parts.push(sentence);
  }
  return parts;
}
