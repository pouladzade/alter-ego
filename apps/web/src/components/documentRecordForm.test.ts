import { describe, expect, it } from 'vitest';
import type { DocumentRecord, DocumentType } from '@alter-ego/shared';
import {
  asksEndDate,
  changeType,
  defaultYear,
  draftFor,
  draftToInput,
  endsLabel,
  periodInput,
  recordLine,
  typesByGroup,
} from './documentRecordForm';

const permit: DocumentType = {
  id: 'de.residence-permit@1',
  name: 'Residence permit',
  group: 'identity',
  period: 'none',
  expires: true,
  fields: [{ name: 'number', label: 'Number', kind: 'text', class: 'never_model' }],
};
const payslip: DocumentType = {
  id: 'payslip@1',
  name: 'Payslip',
  group: 'tax',
  period: 'month',
  expires: false,
  fields: [{ name: 'gross', label: 'Gross pay', kind: 'number', class: 'normal' }],
};
const wageTax: DocumentType = {
  id: 'de.wage-tax-certificate@1',
  name: 'Wage tax certificate',
  group: 'tax',
  period: 'year',
  expires: false,
  fields: [],
};
const cv: DocumentType = {
  id: 'cv@1',
  name: 'CV',
  group: 'work',
  period: 'none',
  expires: false,
  fields: [],
};

const record: DocumentRecord = {
  id: 'r1',
  documentId: 'd1',
  docType: permit.id,
  groupName: 'identity',
  title: null,
  issuer: 'Example office',
  issued: '2024-01-10',
  validUntil: '2027-01-09',
  period: null,
  fields: { number: 'planted' },
  review: 'confirmed',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('which fields a type asks for', () => {
  it('asks for an end date only when the type ends', () => {
    expect(asksEndDate(permit)).toBe(true);
    expect(asksEndDate(payslip)).toBe(false);
    expect(asksEndDate(undefined)).toBe(false);
  });

  it('asks for a year, a month or no period', () => {
    expect(periodInput(wageTax)?.label).toBe('Year');
    expect(periodInput(payslip)?.placeholder).toBe('2025-03');
    expect(periodInput(cv)).toBeNull();
    const month = new RegExp(`^${periodInput(payslip)?.pattern ?? ''}$`);
    expect(month.test('2025-03')).toBe(true);
    expect(month.test('2025-13')).toBe(false);
  });

  it('groups the types in a fixed order', () => {
    expect(typesByGroup([permit, payslip, cv, wageTax]).map((g) => g.group)).toEqual([
      'work',
      'tax',
      'identity',
    ]);
  });
});

describe('the draft', () => {
  it('starts from the record, or from the first type', () => {
    expect(draftFor(record, [permit]).validUntil).toBe('2027-01-09');
    expect(draftFor(null, [permit, cv]).docType).toBe('cv@1');
  });

  it('drops what a new type cannot hold', () => {
    const draft = draftFor(record, [permit]);
    const next = changeType(draft, payslip);
    expect(next.groupName).toBe('tax');
    expect(next.validUntil).toBe('');
    expect(next.fields).toEqual({});
    expect(changeType({ ...draft, period: '2025' }, wageTax).period).toBe('2025');
    expect(changeType({ ...draft, period: '2025' }, payslip).period).toBe('');
  });

  it('sends only what the type asks for', () => {
    const draft = { ...draftFor(null, [payslip]), period: ' 2025-03 ', validUntil: '2030-01-01' };
    const input = draftToInput({ ...draft, fields: { gross: '4100', stray: 'x' } }, payslip);
    expect(input).toEqual({
      docType: 'payslip@1',
      groupName: 'tax',
      title: null,
      issuer: null,
      issued: null,
      validUntil: null,
      period: '2025-03',
      fields: { gross: '4100' },
    });
  });
});

describe('lines on the page', () => {
  it('says how far the end is', () => {
    expect(endsLabel(47)).toBe('ends in 47 days');
    expect(endsLabel(0)).toBe('ends today');
    expect(endsLabel(-3)).toBe('ended 3 days ago');
  });

  it('describes a record without its hidden fields', () => {
    const line = recordLine(record, permit);
    expect(line).toBe('Residence permit · issued 2024-01-10 · valid until 2027-01-09');
    expect(line).not.toContain('planted');
  });

  it('asks for last year first', () => {
    expect(defaultYear(new Date(2026, 5, 15))).toBe('2025');
  });
});
