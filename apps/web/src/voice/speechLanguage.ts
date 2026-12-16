const GERMAN_WORDS = new Set([
  'der',
  'die',
  'das',
  'und',
  'ist',
  'nicht',
  'ich',
  'sie',
  'wir',
  'ein',
  'eine',
  'mit',
  'für',
  'auf',
  'den',
  'dem',
  'von',
  'zu',
  'hat',
  'habe',
  'wird',
  'werden',
  'bitte',
  'auch',
  'noch',
  'oder',
  'aber',
  'wenn',
  'wie',
  'was',
  'kann',
]);
const ENGLISH_WORDS = new Set([
  'the',
  'and',
  'is',
  'not',
  'you',
  'we',
  'a',
  'an',
  'with',
  'for',
  'on',
  'of',
  'to',
  'has',
  'have',
  'will',
  'please',
  'also',
  'still',
  'or',
  'but',
  'if',
  'how',
  'what',
  'can',
  'your',
]);

/** Picks the speech voice language for a reply: German or English (the default). */
export function guessLanguage(text: string): 'de-DE' | 'en-US' {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let de = /[äöüß]/i.test(text) ? 2 : 0;
  let en = 0;
  for (const w of words) {
    if (GERMAN_WORDS.has(w)) de += 1;
    if (ENGLISH_WORDS.has(w)) en += 1;
  }
  return de > en ? 'de-DE' : 'en-US';
}
