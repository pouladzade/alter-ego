import { describe, expect, it } from 'vitest';
import { cutPassages, PASSAGE_MAX_WORDS, PASSAGE_OVERLAP_WORDS, wordCount } from '../src';

/** Eleven words: The, N, line, records, an, ordinary, observation, about, indexing, and, retrieval. */
function sentence(n: number): string {
  return `The ${n} line records an ordinary observation about indexing and retrieval.`;
}

/** Nine sentences: 99 words. */
function paragraph(p: number): string {
  return Array.from({ length: 9 }, (_, i) => sentence(p * 100 + i)).join(' ');
}

describe('cutPassages', () => {
  it('cuts a long page into short passages with exact offsets and overlap', () => {
    const page = Array.from({ length: 10 }, (_, p) => paragraph(p)).join('\n\n');
    const passages = cutPassages(page);

    expect(wordCount(page)).toBeGreaterThan(PASSAGE_MAX_WORDS);
    expect(passages.length).toBeGreaterThan(1);

    for (const passage of passages) {
      expect(passage.text).toBe(page.slice(passage.startOffset, passage.endOffset));
      expect(wordCount(passage.text)).toBeLessThanOrEqual(PASSAGE_MAX_WORDS);
    }

    for (let i = 0; i < passages.length; i += 1) {
      const current = passages[i];
      if (i === 0) {
        expect(current?.startOffset).toBe(0);
      } else {
        const previous = passages[i - 1];
        expect(current?.startOffset).toBeGreaterThan(previous?.startOffset ?? -1);
        expect(current?.endOffset).toBeGreaterThan(previous?.endOffset ?? -1);
      }
      if (i + 1 < passages.length) {
        // Every passage except the last is at least 200 words.
        expect(wordCount(current?.text ?? '')).toBeGreaterThanOrEqual(200);
      }
    }

    // Neighbouring passages share exactly the configured overlap.
    for (let i = 0; i + 1 < passages.length; i += 1) {
      const previous = passages[i];
      const next = passages[i + 1];
      if (!previous || !next) continue;
      expect(wordCount(page.slice(next.startOffset, previous.endOffset))).toBe(
        PASSAGE_OVERLAP_WORDS,
      );
    }

    expect(passages[passages.length - 1]?.endOffset).toBe(page.length);
  });

  it('prefers a paragraph end over an earlier sentence end', () => {
    const page = Array.from({ length: 10 }, (_, p) => paragraph(p)).join('\n\n');
    // Paragraphs are 99 words, so the first paragraph end reachable from the
    // 250-word target is after three paragraphs: word index 297.
    expect(wordCount(cutPassages(page)[0]?.text ?? '')).toBe(297);
  });

  it('falls back to sentence ends when there are no paragraph breaks', () => {
    const page = Array.from({ length: 40 }, (_, i) => sentence(i)).join(' ');
    const passages = cutPassages(page);
    expect(passages.length).toBeGreaterThan(1);
    for (let i = 0; i + 1 < passages.length; i += 1) {
      expect(passages[i]?.text.trimEnd().endsWith('.')).toBe(true);
    }
  });

  it('keeps a short page as one passage', () => {
    const page = 'One short page that stays whole.';
    expect(cutPassages(page)).toEqual([{ startOffset: 0, endOffset: page.length, text: page }]);
  });

  it('gives empty and whitespace-only text no passages', () => {
    expect(cutPassages('')).toEqual([]);
    expect(cutPassages('   \n\t  ')).toEqual([]);
  });

  it('counts combining marks as part of the same word', () => {
    expect(wordCount('नमस्ते दुनिया')).toBe(2);
    expect(wordCount('नमस्ते')).toBe(1);
    expect(wordCount('दुनिया')).toBe(1);
  });

  it('treats only a blank line as a paragraph end, never a single newline', () => {
    // A single newline inside each sentence mimics PDF line wrapping; those
    // newlines must never become cut points.
    const page = Array.from({ length: 40 }, (_, i) => sentence(i)).join(' ');
    const wrapped = page.split(' ').join('\n');
    const passages = cutPassages(wrapped);

    for (const passage of passages) {
      expect(passage.text).toBe(wrapped.slice(passage.startOffset, passage.endOffset));
    }
    for (let i = 0; i + 1 < passages.length; i += 1) {
      // Cut points are real sentence ends (period + whitespace), not the
      // single newlines that wrap lines inside the sentences.
      expect(passages[i]?.text.trimEnd().endsWith('.')).toBe(true);
    }
  });

  it('never cuts 3.5, example.com or e.g. in half', () => {
    const page =
      Array.from({ length: 40 }, (_, i) => sentence(i)).join(' ') +
      ' Version 3.5 is on example.com, e.g. for the manual.';
    const passages = cutPassages(page);

    for (const token of ['3.5', 'example.com', 'e.g.']) {
      let from = page.indexOf(token);
      while (from !== -1) {
        const to = from + token.length;
        expect(passages.some((p) => p.startOffset <= from && to <= p.endOffset)).toBe(true);
        from = page.indexOf(token, from + 1);
      }
    }
  });
});
