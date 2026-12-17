import { describe, expect, it } from 'vitest';
import type { Claim } from '@alter-ego/shared';
import {
  earlierValues,
  factField,
  factLabel,
  factValue,
  matches,
  sortMemory,
  typeFor,
} from './memoryText';

const claim = (id: string, more: Partial<Claim> = {}): Claim => ({
  id,
  subjectEntityId: 'owner',
  field: 'notice_period',
  valueType: 'text',
  value: '2 months',
  sourceKind: 'owner_stated',
  sourceRef: null,
  sourceSpan: null,
  reviewState: 'accepted',
  validFrom: null,
  validTo: null,
  supersedesClaimId: null,
  supersededAt: null,
  sensitivity: 'private',
  processingScope: 'owner',
  recordedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...more,
});
const ids = (claims: readonly Claim[]): string[] => claims.map((c) => c.id);

describe('the memory page', () => {
  it('reads and writes names in plain words', () => {
    expect(factLabel('notice_period')).toBe('Notice period');
    expect(factField(' Notice period? ')).toBe('notice_period');
    expect(factField('Straße & Ort')).toBe('straße_ort');
    expect(factField('?!')).toBe('');
  });

  it('shows amounts and yes or no, and keeps a type only while it fits', () => {
    expect(factValue({ valueType: 'money', value: '150050:EUR' })).toBe('1,500.5 EUR');
    expect(factValue({ valueType: 'boolean', value: 'false' })).toBe('No');
    expect(typeFor('date', '2026-12-17')).toBe('date');
    expect(typeFor('date', 'next week')).toBe('text');
  });

  it('puts every fact in one place, and a replaced one only behind the newer one', () => {
    const all = [
      claim('old', { reviewState: 'superseded', supersededAt: '2026-01-02T00:00:00.000Z' }),
      claim('new', { supersedesClaimId: 'old' }),
      claim('asked', { reviewState: 'proposed' }),
      claim('doubt', { reviewState: 'disputed' }),
      claim('gone', { reviewState: 'withdrawn' }),
      claim('over', { validTo: '2026-01-31' }),
      claim('last-day', { field: 'a', validTo: '2026-02-01' }),
    ];
    const memory = sortMemory(all, '2026-02-01');
    expect(ids(memory.known)).toEqual(['last-day', 'new']);
    expect(ids(memory.toCheck)).toEqual(['asked', 'doubt']);
    expect(ids(memory.past)).toEqual(['gone', 'over']);
    expect(ids(earlierValues(all[1] as Claim, all))).toEqual(['old']);
  });

  it('finds a fact by its name or its value', () => {
    expect(matches(claim('a'), 'NOTICE per')).toBe(true);
    expect(matches(claim('a'), '2 mon')).toBe(true);
    expect(matches(claim('a'), 'salary')).toBe(false);
  });
});
