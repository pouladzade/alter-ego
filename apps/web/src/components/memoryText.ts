import type { Claim, SourceKind, ValueType } from '@alter-ego/shared';
import { validateClaimValue } from '@alter-ego/shared';

/** "notice_period" as the owner reads it. */
export function factLabel(field: string): string {
  const words = field.replace(/[_\s]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the owner typed as the name the clone uses: "Notice period" is `notice_period`. */
export function factField(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

export function factValue(claim: Pick<Claim, 'value' | 'valueType'>): string {
  if (claim.valueType === 'boolean') return claim.value === 'true' ? 'Yes' : 'No';
  const money = claim.valueType === 'money' ? /^(-?\d+):([A-Z]{3})$/.exec(claim.value) : null;
  if (money) {
    const amount = Number(money[1]) / 100;
    return `${amount.toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${money[2]}`;
  }
  return claim.value;
}

/** A changed value keeps its type when it still fits; otherwise it is plain text. */
export function typeFor(before: ValueType, value: string): ValueType {
  return validateClaimValue(before, value) === null ? before : 'text';
}

export const SOURCE: Readonly<Record<SourceKind, string>> = {
  owner_stated: 'You said it',
  extracted: 'Found in a document or on a page',
  inferred: 'Your clone concluded it',
  system: 'From the app',
};

export interface Memory {
  /** Not used until the owner says whether it is right. */
  toCheck: Claim[];
  /** What the clone uses. */
  known: Claim[];
  /** Forgotten, or no longer valid. Facts that were replaced are the history of the newer one. */
  past: Claim[];
}

export function sortMemory(claims: readonly Claim[], today: string): Memory {
  const memory: Memory = { toCheck: [], known: [], past: [] };
  for (const claim of claims) {
    if (claim.reviewState === 'superseded') continue;
    if (claim.reviewState === 'proposed' || claim.reviewState === 'disputed') {
      memory.toCheck.push(claim);
    } else if (claim.reviewState === 'withdrawn' || isOver(claim, today)) {
      memory.past.push(claim);
    } else {
      memory.known.push(claim);
    }
  }
  memory.known.sort((a, b) => factLabel(a.field).localeCompare(factLabel(b.field)));
  return memory;
}

export function isOver(claim: Pick<Claim, 'validTo'>, today: string): boolean {
  return claim.validTo !== null && claim.validTo < today;
}

/** The values before this one, newest first. */
export function earlierValues(claim: Claim, all: readonly Claim[]): Claim[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const earlier: Claim[] = [];
  let next = claim.supersedesClaimId;
  while (next !== null) {
    const before = byId.get(next);
    if (!before || earlier.includes(before)) break;
    earlier.push(before);
    next = before.supersedesClaimId;
  }
  return earlier;
}

export function matches(claim: Claim, search: string): boolean {
  const text = `${factLabel(claim.field)} ${factValue(claim)}`.toLowerCase();
  return text.includes(search.trim().toLowerCase());
}
