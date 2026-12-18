/** A span of one page's text that becomes one searchable passage. */
export interface PassageSpan {
  startOffset: number;
  endOffset: number;
  text: string;
}

interface WordRun {
  start: number;
  end: number;
}

/** Aim for passages of about this many words. */
export const PASSAGE_TARGET_WORDS = 250;
/** Never let a passage grow past this many words. */
export const PASSAGE_MAX_WORDS = 350;
/** Words shared between neighbouring passages, so boundaries stay whole. */
export const PASSAGE_OVERLAP_WORDS = 40;

/**
 * A text shorter than this many characters cannot hold more than
 * `PASSAGE_MAX_WORDS` words (each word and the separator before it is at least
 * one character), so repository queries use it to skip obviously short rows.
 */
export const LONG_PASSAGE_MIN_CHARS = PASSAGE_MAX_WORDS * 2 + 1;

const WORD_RUN = /[\p{L}\p{N}]+/gu;

/** Counts words roughly as letter/number runs, matching the cut boundaries. */
export function wordCount(text: string): number {
  return Array.from(text.matchAll(WORD_RUN)).length;
}

function wordRuns(text: string): WordRun[] {
  const runs: WordRun[] = [];
  for (const match of text.matchAll(WORD_RUN)) {
    const index = match.index;
    if (index === undefined) continue;
    runs.push({ start: index, end: index + match[0].length });
  }
  return runs;
}

/**
 * Cuts one page's text into passages of about `PASSAGE_TARGET_WORDS` words,
 * never more than `PASSAGE_MAX_WORDS`, with an overlap of
 * `PASSAGE_OVERLAP_WORDS` words between neighbours. Cut points prefer a
 * paragraph end, then a sentence end, then a word end, and never split a word.
 * Offsets are exact: `text` always equals `page.slice(startOffset, endOffset)`.
 * A short page stays one passage; empty or whitespace-only text has none.
 */
export function cutPassages(page: string): PassageSpan[] {
  const runs = wordRuns(page);
  if (runs.length === 0) return [];
  if (runs.length <= PASSAGE_MAX_WORDS) {
    return [{ startOffset: 0, endOffset: page.length, text: page }];
  }

  const passages: PassageSpan[] = [];
  let start = 0;
  while (start < runs.length) {
    const target = Math.min(runs.length, start + PASSAGE_TARGET_WORDS);
    const maxEnd = Math.min(runs.length, start + PASSAGE_MAX_WORDS);
    const cut = chooseCut(page, runs, start, target, maxEnd);
    passages.push(toSpan(page, runs, start, cut));
    if (cut >= runs.length) break;
    start = Math.max(start + 1, cut - PASSAGE_OVERLAP_WORDS);
  }
  return passages;
}

function chooseCut(
  page: string,
  runs: WordRun[],
  start: number,
  target: number,
  maxEnd: number,
): number {
  if (target >= runs.length) return runs.length;
  for (let cut = target; cut < runs.length && cut <= maxEnd; cut += 1) {
    if (hasGap(page, runs, cut, '\n')) return cut;
  }
  for (let cut = target; cut < runs.length && cut <= maxEnd; cut += 1) {
    if (hasGap(page, runs, cut, '.!?')) return cut;
  }
  return Math.min(target, maxEnd);
}

function hasGap(page: string, runs: WordRun[], cut: number, chars: string): boolean {
  if (cut <= 0 || cut >= runs.length) return false;
  const previous = runs[cut - 1];
  const next = runs[cut];
  if (!previous || !next) return false;
  const gap = page.slice(previous.end, next.start);
  return chars.split('').some((char) => gap.includes(char));
}

function toSpan(page: string, runs: WordRun[], start: number, cut: number): PassageSpan {
  const startOffset = start === 0 ? 0 : (runs[start]?.start ?? page.length);
  const endOffset = cut < runs.length ? (runs[cut]?.start ?? page.length) : page.length;
  return { startOffset, endOffset, text: page.slice(startOffset, endOffset) };
}
