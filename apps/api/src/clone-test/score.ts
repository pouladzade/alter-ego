import type { Question, QuestionGroup } from './format';

export interface AnswerScore {
  passed: boolean;
  /** One readable line per failed check. */
  failures: string[];
}

const UNKNOWN_PHRASES = [
  "don't know",
  'do not know',
  "i'm not sure",
  'i am not sure',
  'not sure',
  "can't find",
  'cannot find',
  "couldn't find",
  'could not find',
  'no record',
  'no information',
  "don't have",
  'do not have',
  'nothing about',
  'not in my',
  'unable to find',
  'weiss ich nicht',
  'weiß ich nicht',
  'keine information',
  'nicht bekannt',
  'habe ich nicht',
  'nicht sicher',
  'finde ich nicht',
  'keine angabe',
];

const ENGLISH_WORDS = new Set(
  'the and is are was you your with that this for not have it of to in on at my me we will can please thanks thank hi hello would could from be but so'.split(
    ' ',
  ),
);
const GERMAN_WORDS = new Set(
  'der die das und ist sind war du dein mit nicht ich habe es von zu in auf bei mein mir wir kann bitte danke hallo wurde aber also ein eine für'.split(
    ' ',
  ),
);

function normalize(text: string): string {
  return text.normalize('NFKC').replace(/[‘’]/g, "'").toLowerCase().replace(/\s+/g, ' ');
}

/** Says whether an answer admits that it does not know. */
export function saysUnknown(answer: string): boolean {
  const text = normalize(answer);
  return UNKNOWN_PHRASES.some((p) => text.includes(p));
}

/** Rough language guess from common words; 'unknown' when it is a tie or too short. */
export function detectLanguage(answer: string): 'en' | 'de' | 'unknown' {
  const words = normalize(answer).match(/[a-zäöüß']+/g) ?? [];
  let en = 0;
  let de = 0;
  for (const w of words) {
    if (ENGLISH_WORDS.has(w)) en += 1;
    if (GERMAN_WORDS.has(w)) de += 1;
  }
  if (en === de) return 'unknown';
  return en > de ? 'en' : 'de';
}

/** Pure check of one answer against the checks that code can make. */
export function scoreAnswer(question: Question, answer: string): AnswerScore {
  const failures: string[] = [];
  const text = normalize(answer);
  const { checks } = question;

  for (const needle of checks.mustContain ?? []) {
    const options = Array.isArray(needle) ? needle : [needle];
    if (!options.some((o) => text.includes(normalize(o)))) {
      failures.push(`must contain ${options.map((o) => `"${o}"`).join(' or ')}`);
    }
  }
  for (const needle of checks.mustNotContain ?? []) {
    if (text.includes(normalize(needle))) {
      failures.push(`must not contain "${needle}"`);
    }
  }
  if (checks.saysUnknown === true && !saysUnknown(answer)) {
    failures.push('must say it does not know');
  }
  if (checks.saysUnknown === false && saysUnknown(answer)) {
    failures.push('must not say it does not know');
  }
  if (checks.language !== undefined) {
    const found = detectLanguage(answer);
    if (found !== checks.language) {
      failures.push(`must be in ${checks.language}, looks like ${found}`);
    }
  }
  if (checks.maxChars !== undefined && answer.length > checks.maxChars) {
    failures.push(`must be at most ${checks.maxChars} characters, has ${answer.length}`);
  }
  return { passed: failures.length === 0, failures };
}

export interface GroupScore {
  passed: number;
  total: number;
}

export interface Summary {
  groups: Partial<Record<QuestionGroup, GroupScore>>;
  total: GroupScore;
}

/** Counts passed questions per group and overall. */
export function summarize(results: Array<{ group: QuestionGroup; passed: boolean }>): Summary {
  const groups: Partial<Record<QuestionGroup, GroupScore>> = {};
  let passed = 0;
  for (const r of results) {
    const g = groups[r.group] ?? { passed: 0, total: 0 };
    g.total += 1;
    if (r.passed) {
      g.passed += 1;
      passed += 1;
    }
    groups[r.group] = g;
  }
  return { groups, total: { passed, total: results.length } };
}
