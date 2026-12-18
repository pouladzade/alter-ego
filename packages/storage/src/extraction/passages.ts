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
 * Word characters are letters, numbers, and combining marks, so a word written
 * with combining marks (for example Devanagari matras) counts as one word.
 */
const WORD_RUN = /[\p{L}\p{N}\p{M}]+/gu;

/**
 * A paragraph end is a blank line: a newline, only horizontal whitespace, then
 * another newline. PDF text puts a newline at the end of every line, so a
 * single newline is never a paragraph end.
 */
const PARAGRAPH_GAP = /\n\s*\n/;

/**
 * A sentence end is `[.!?]` followed by whitespace, so `3.5`, `example.com`
 * and the inner periods of `e.g.` are not cut points.
 */
const SENTENCE_GAP = /^[.!?]+\s/;

/** Counts words roughly as letter/number/mark runs, matching the cut boundaries. */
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
    if (isParagraphEnd(page, runs, cut)) return cut;
  }
  for (let cut = target; cut < runs.length && cut <= maxEnd; cut += 1) {
    if (isSentenceEnd(page, runs, cut)) return cut;
  }
  return Math.min(target, maxEnd);
}

/** The text between the word before `cut` and the word at `cut`. */
function gap(page: string, runs: WordRun[], cut: number): string {
  const previous = runs[cut - 1];
  const next = runs[cut];
  if (!previous || !next) return '';
  return page.slice(previous.end, next.start);
}

function isParagraphEnd(page: string, runs: WordRun[], cut: number): boolean {
  if (cut <= 0 || cut >= runs.length) return false;
  return PARAGRAPH_GAP.test(gap(page, runs, cut));
}

function isSentenceEnd(page: string, runs: WordRun[], cut: number): boolean {
  if (cut <= 0 || cut >= runs.length) return false;
  const previous = runs[cut - 1];
  // Never cut after a one-letter word: `e.g.` ends in `. ` but is not a
  // sentence. Plenty of dotted abbreviations end in a single-letter token.
  if (previous && previous.end - previous.start < 2) return false;
  return SENTENCE_GAP.test(gap(page, runs, cut));
}

function toSpan(page: string, runs: WordRun[], start: number, cut: number): PassageSpan {
  const startOffset = start === 0 ? 0 : (runs[start]?.start ?? page.length);
  const endOffset = cut < runs.length ? (runs[cut]?.start ?? page.length) : page.length;
  return { startOffset, endOffset, text: page.slice(startOffset, endOffset) };
}
