import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AuditRepository,
  DocumentRecordRepository,
  VaultRepository,
  VaultStore,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import { DocumentsService } from '../src/documents/documents.service';
import {
  findDocumentSetsDir,
  findDocumentTypesDir,
  loadDocumentCatalog,
} from '../src/document-records/document-catalog';
import type { DocumentCatalog } from '../src/document-records/document-catalog';
import {
  DocumentRecordsService,
  HIDDEN,
  daysBetween,
  isCalendarDate,
  periodFits,
} from '../src/document-records/document-records.service';
import { buildAssistantTools } from '../src/agent/assistant-tools';
import type { AssistantDeps, ToolSpec } from '../src/agent/assistant-tools';
import type { AuthorizationContext } from '../src/authorization/authorization-context';

const OWNER_CTX: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
/** Noon on 15 June 2026, so the local day is the same in every time zone of the tests. */
const NOW = new Date(2026, 5, 15, 12, 0, 0);
const PERMIT_NUMBER = 'ZX-4471-planted';

const catalog: DocumentCatalog = loadDocumentCatalog(findDocumentTypesDir(), findDocumentSetsDir());

let dir: string;
let db: DatabaseConnection;
let docs: DocumentsService;
let records: DocumentRecordsService;
let audit: AuditRepository;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-records-'));
  db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const vault = new VaultRepository(db);
  const repo = new DocumentRecordRepository(db);
  audit = new AuditRepository(db);
  docs = new DocumentsService(vault, new VaultStore(join(dir, 'vault')), repo);
  records = new DocumentRecordsService(repo, vault, audit, catalog, () => NOW);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

async function upload(name: string): Promise<{ id: string; vaultFileId: string }> {
  const summary = await docs.upload(OWNER_CTX, {
    fileName: name,
    mimeType: 'text/plain',
    content: Buffer.from(`synthetic text of ${name}`, 'utf8'),
  });
  return { id: summary.id, vaultFileId: summary.vaultFileId };
}

async function confirmed(name: string, input: Record<string, unknown>) {
  const doc = await upload(name);
  return records.save(OWNER_CTX, doc.id, input, 'confirmed');
}

describe('document types and sets', () => {
  it('loads every shipped type and set', () => {
    expect(catalog.types).toHaveLength(16);
    expect(catalog.setById.has('de.tax-return.employee@1')).toBe(true);
    expect(catalog.setById.has('apartment-application@1')).toBe(true);
    const permit = catalog.typeById.get('de.residence-permit@1');
    expect(permit?.expires).toBe(true);
    expect(permit?.fields.find((f) => f.name === 'number')?.class).toBe('never_model');
  });

  it('names the broken file when a type does not validate', () => {
    const types = join(dir, 'types');
    const sets = join(dir, 'sets');
    mkdirSync(types);
    mkdirSync(sets);
    writeFileSync(join(types, 'good.json'), JSON.stringify(catalog.types[0]));
    writeFileSync(join(types, 'broken.json'), JSON.stringify({ id: 'x@1', name: 'X' }));
    writeFileSync(join(sets, 'none.json'), JSON.stringify(catalog.sets[0]));
    expect(() => loadDocumentCatalog(types, sets)).toThrow(/broken\.json/);
  });

  it('refuses a set that names an unknown type', () => {
    const types = join(dir, 'types');
    const sets = join(dir, 'sets');
    mkdirSync(types);
    mkdirSync(sets);
    writeFileSync(join(types, 'cv.json'), JSON.stringify(catalog.typeById.get('cv@1')));
    writeFileSync(
      join(sets, 'bad.json'),
      JSON.stringify({
        id: 'bad@1',
        name: 'Bad',
        for: 'none',
        slots: [{ label: 'Ghost', types: ['ghost@1'], min: 1 }],
      }),
    );
    expect(() => loadDocumentCatalog(types, sets)).toThrow(/ghost@1/);
  });
});

describe('saving a record', () => {
  it('stores a confirmed record and takes the group from the type', async () => {
    const saved = await confirmed('wage-2025.txt', {
      docType: 'de.wage-tax-certificate@1',
      period: '2025',
      issuer: 'Example GmbH',
    });
    expect(saved.groupName).toBe('tax');
    expect(saved.review).toBe('confirmed');
    expect(records.list(OWNER_CTX)).toHaveLength(1);
  });

  it('replaces the record of a document and keeps its id', async () => {
    const doc = await upload('cv.txt');
    const first = records.save(OWNER_CTX, doc.id, { docType: 'cv@1' }, 'proposed');
    const second = records.save(OWNER_CTX, doc.id, { docType: 'cv@1', title: 'CV' }, 'confirmed');
    expect(second.id).toBe(first.id);
    expect(second.title).toBe('CV');
    expect(records.list(OWNER_CTX)).toHaveLength(1);
  });

  it('refuses an unknown type', async () => {
    const doc = await upload('a.txt');
    expect(() => records.save(OWNER_CTX, doc.id, { docType: 'ghost@1' }, 'confirmed')).toThrow(
      /known types/,
    );
    expect(
      audit.list().some((e) => e.action === 'document_record.save' && e.decision === 'deny'),
    ).toBe(true);
  });

  it('refuses fields that do not fit the type', async () => {
    const doc = await upload('a.txt');
    const save = (input: Record<string, unknown>) => () =>
      records.save(OWNER_CTX, doc.id, input, 'confirmed');
    expect(save({ docType: 'cv@1', fields: { shoeSize: '44' } })).toThrow(/no field/);
    expect(save({ docType: 'cv@1', validUntil: '2030-01-01' })).toThrow(/no end date/);
    expect(save({ docType: 'cv@1', period: '2025' })).toThrow(/no period/);
    expect(save({ docType: 'payslip@1', period: '2025' })).toThrow(/month/);
    expect(save({ docType: 'de.tax-return@1', period: '2025-03' })).toThrow(/year/);
    expect(save({ docType: 'passport@1', validUntil: '2030-02-30' })).toThrow(/real date/);
    expect(save({ docType: 'cv@1', groupName: 'holidays' })).toThrow();
    expect(records.list(OWNER_CTX)).toHaveLength(0);
  });

  it('refuses a record for a document that does not exist', () => {
    expect(() => records.save(OWNER_CTX, 'no-such-doc', { docType: 'cv@1' }, 'confirmed')).toThrow(
      /not found/,
    );
  });

  it('deleting the document deletes its record', async () => {
    const doc = await upload('passport.txt');
    records.save(
      OWNER_CTX,
      doc.id,
      { docType: 'passport@1', validUntil: '2030-01-01' },
      'confirmed',
    );
    docs.delete(OWNER_CTX, doc.vaultFileId);
    expect(records.list(OWNER_CTX)).toHaveLength(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM document_record').get()).toEqual({ n: 0 });
  });
});

describe('what is missing', () => {
  it('gate of slice 4: a 2025 tax year with one wage tax certificate misses only the health insurance certificate', async () => {
    await confirmed('wage-2025.txt', { docType: 'de.wage-tax-certificate@1', period: '2025' });
    const result = records.missing(OWNER_CTX, 'de.tax-return.employee@1', '2025');
    const missing = result.slots
      .filter((slot) => slot.missing > 0)
      .map((slot) => `${slot.label}: missing ${slot.missing}`);
    expect(missing).toEqual(['Health insurance certificate: missing 1']);
    expect(result.slots.find((slot) => slot.label === 'Receipts')?.missing).toBe(0);
  });

  it('counts only records of the asked year, and never proposed ones', async () => {
    await confirmed('wage-2024.txt', { docType: 'de.wage-tax-certificate@1', period: '2024' });
    const doc = await upload('health-2025.txt');
    records.save(
      OWNER_CTX,
      doc.id,
      { docType: 'de.health-insurance-certificate@1', period: '2025' },
      'proposed',
    );
    const result = records.missing(OWNER_CTX, 'de.tax-return.employee@1', '2025');
    expect(result.slots.map((slot) => slot.have)).toEqual([0, 0, 0]);
  });

  it('a month period counts for its year', () => {
    const set = catalog.setById.get('de.tax-return.employee@1');
    if (!set) throw new Error('missing set');
    expect(periodFits(set, '2025', '2025-03')).toBe(true);
    expect(periodFits(set, '2025', '2024-12')).toBe(false);
    expect(periodFits(set, '2025', null)).toBe(false);
  });

  it('a slot valid now ignores expired records', async () => {
    await confirmed('old-passport.txt', { docType: 'passport@1', validUntil: '2026-06-14' });
    for (const month of ['2026-03', '2026-04', '2026-05']) {
      await confirmed(`payslip-${month}.txt`, { docType: 'payslip@1', period: month });
    }
    await confirmed('credit.txt', { docType: 'credit-report@1', validUntil: '2026-06-15' });
    const result = records.missing(OWNER_CTX, 'apartment-application@1', null);
    expect(result.slots.map((slot) => [slot.label, slot.missing])).toEqual([
      ['Identity', 1],
      ['Payslips', 0],
      ['Credit report', 0],
    ]);
  });

  it('asks for a year for a yearly set and names an unknown set', () => {
    expect(() => records.missing(OWNER_CTX, 'de.tax-return.employee@1', null)).toThrow(/year/);
    expect(() => records.missing(OWNER_CTX, 'ghost@1', '2025')).toThrow(/not found/);
  });
});

describe('what ends soon', () => {
  it('lists confirmed records inside the window and past ones, nearest first', async () => {
    await confirmed('permit.txt', { docType: 'de.residence-permit@1', validUntil: '2026-08-01' });
    await confirmed('expired.txt', { docType: 'id-card@1', validUntil: '2026-01-31' });
    await confirmed('far.txt', { docType: 'passport@1', validUntil: '2031-01-01' });
    await confirmed('cv.txt', { docType: 'cv@1' });
    const doc = await upload('proposed.txt');
    records.save(
      OWNER_CTX,
      doc.id,
      { docType: 'passport@1', validUntil: '2026-07-01' },
      'proposed',
    );

    const result = records.ending(OWNER_CTX, 90);
    expect(result.records.map((r) => [r.docType, r.daysUntil])).toEqual([
      ['id-card@1', -135],
      ['de.residence-permit@1', 47],
    ]);
  });

  it('counts days by the calendar', () => {
    expect(daysBetween('2026-06-15', '2026-06-15')).toBe(0);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2028-02-29')).toBe(true);
  });
});

describe('the clone never sees a never_model value', () => {
  function tools(): Map<string, ToolSpec> {
    const deps = {
      documents: docs,
      records,
    } as unknown as AssistantDeps;
    return new Map(buildAssistantTools(OWNER_CTX, deps).map((tool) => [tool.name, tool]));
  }

  it('hides it in documents_list, in a proposal and in what ends soon', async () => {
    await confirmed('permit.txt', {
      docType: 'de.residence-permit@1',
      validUntil: '2026-08-01',
      fields: { number: PERMIT_NUMBER },
    });
    const other = await upload('permit-copy.txt');
    const byName = tools();

    const listed = JSON.stringify(byName.get('documents_list')?.run({}));
    const proposed = JSON.stringify(
      byName.get('document_record_propose')?.run({
        documentId: other.id,
        docType: 'de.residence-permit@1',
        fields: { number: PERMIT_NUMBER },
      }),
    );
    const ending = JSON.stringify(byName.get('documents_ending')?.run({ days: 90 }));
    const missing = JSON.stringify(
      byName.get('document_set_missing')?.run({ setId: 'apartment-application@1' }),
    );

    for (const output of [listed, proposed, ending, missing]) {
      expect(output).not.toContain(PERMIT_NUMBER);
    }
    expect(listed).toContain(HIDDEN);
    expect(proposed).toContain(HIDDEN);
    expect(ending).toContain(HIDDEN);
    // The proposal is stored for the owner, but only as proposed.
    expect(records.list(OWNER_CTX).find((r) => r.documentId === other.id)?.review).toBe('proposed');
  });
});
