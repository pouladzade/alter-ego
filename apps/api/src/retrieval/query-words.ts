/** Words that say nothing about what is being looked for, in English and German. */
const FILLER = new Set(
  (
    'the and for are was were has have had how what when where which who why does did can could ' +
    'with from about this that there their your you mine many much txt pdf ' +
    'der die das den dem des ein eine einen einem einer und oder ist sind war waren hat habe ' +
    'haben wie was wann wer wem wen welche welcher welches mein meine meinen meiner mit von vom ' +
    'für auf bei zum zur nicht'
  ).split(' '),
);

/** The words of a question worth searching for, without punctuation or filler. */
export function queryWords(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((word) => word.length > 2 && !FILLER.has(word)))];
}

/** A full-text query that matches any of the words. Each one is quoted, so it is never syntax. */
export function anyOf(words: readonly string[]): string {
  return words.map((word) => `"${word}"`).join(' OR ');
}

/** A full-text query that matches every word. Each one is quoted, so it is never syntax. */
export function allOf(words: readonly string[]): string {
  return words.map((word) => `"${word}"`).join(' ');
}
