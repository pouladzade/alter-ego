import { describe, expect, it } from 'vitest';
import { MAX_SPOKEN_CHARS } from '@alter-ego/shared';
import { spokenParts } from './spokenParts';

describe('spokenParts', () => {
  it('starts with the first sentence and joins the following ones', () => {
    expect(
      spokenParts('I checked your mail this morning. Two people wrote. One wants to meet.', 'en'),
    ).toEqual(['I checked your mail this morning.', 'Two people wrote. One wants to meet.']);
  });

  it('reads a very short start together with the next sentence', () => {
    expect(spokenParts('Yes. I sent it to the company an hour ago.', 'en')).toEqual([
      'Yes. I sent it to the company an hour ago.',
    ]);
    expect(spokenParts('Erledigt.', 'de')).toEqual(['Erledigt.']);
  });

  it('keeps every word and never makes a part that is too long', () => {
    const text = `${'word '.repeat(400).trim()}. ${'Another short sentence here. '.repeat(40)}`;
    const parts = spokenParts(text, 'en');
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(MAX_SPOKEN_CHARS);
    expect(parts.join(' ')).toBe(text.trim());
  });

  it('has nothing to say about nothing', () => {
    expect(spokenParts('  ', 'en')).toEqual([]);
  });
});
