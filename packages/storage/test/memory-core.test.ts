import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  EntityRepository,
  ClaimRepository,
  RelationshipRepository,
  EvidenceRepository,
  VaultRepository,
  SearchRepository,
  VaultStore,
  extractText,
  isAllowedMimeType,
  isAllowedExtension,
  MAX_UPLOAD_BYTES,
} from '../src';
import type { DatabaseConnection } from '../src';

let db: DatabaseConnection;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-storage-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Builds a minimal but valid single-page PDF with a correct xref table. */
function makePdf(text: string): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  ];
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    out += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('memory-core schema', () => {
  it('applies all migrations 001–023 in order on a fresh fixture database', () => {
    const applied = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as {
      n: number;
    };
    expect(applied.n).toBe(23);

    const rows = db
      .prepare('SELECT version, name FROM schema_migrations ORDER BY version')
      .all() as Array<{ version: number; name: string }>;
    expect(rows.map((r) => r.version)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
    ]);
    expect(rows.map((r) => r.name)).toEqual([
      'initial',
      'memory-core',
      'authority',
      'conversations-domains',
      'operations',
      'provider',
      'mail-connector',
      'mail-connector-hardening',
      'jobs-application-assist',
      'agent-tasks',
      'agent-events',
      'agent-profile',
      'embedding-vectors',
      'effect-ledger',
      'experts',
      'expert-tasks',
      'expert-packages',
      'schedules',
      'reports',
      'checks',
      'secrets',
      'character',
      'document-records',
    ]);
  });

  it('creates exactly one owner identity', () => {
    const entities = new EntityRepository(db);
    const owner = entities.ensureOwner();
    expect(owner.isOwner).toBe(true);
    expect(entities.ensureOwner().id).toBe(owner.id);
    expect(entities.findOwner()?.id).toBe(owner.id);
  });
});

describe('claims: supersession and current validity', () => {
  it('supersedes without mutating the old row and surfaces only the current claim', () => {
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const owner = entities.ensureOwner();

    const original = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'notice_period',
        valueType: 'text',
        value: 'two months',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );
    const result = claims.supersede(original.id, {
      value: 'three months',
      valueType: 'text',
      sourceKind: 'owner_stated',
    });

    expect(result.superseded.id).toBe(original.id);
    expect(result.superseded.reviewState).toBe('superseded');
    expect(result.superseded.value).toBe('two months');
    expect(result.superseded.supersededAt).not.toBeNull();
    expect(result.successor.supersedesClaimId).toBe(original.id);
    expect(result.successor.reviewState).toBe('accepted');

    const current = claims.listCurrent(owner.id, 'notice_period');
    expect(current.map((c) => c.value)).toEqual(['three months']);
  });

  it('treats an expired claim as not current', () => {
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const owner = entities.ensureOwner();

    claims.create(
      {
        subjectEntityId: owner.id,
        field: 'address',
        valueType: 'text',
        value: 'Old Street 1',
        sourceKind: 'owner_stated',
        validTo: '2000-01-01',
      },
      'accepted',
    );
    expect(claims.listCurrent(owner.id, 'address')).toHaveLength(0);
  });

  it('lets contradicting accepted claims coexist until an explicit resolution', () => {
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const owner = entities.ensureOwner();

    claims.create(
      {
        subjectEntityId: owner.id,
        field: 'salary',
        valueType: 'money',
        value: '60000:EUR',
        sourceKind: 'extracted',
      },
      'accepted',
    );
    claims.create(
      {
        subjectEntityId: owner.id,
        field: 'salary',
        valueType: 'money',
        value: '65000:EUR',
        sourceKind: 'owner_stated',
      },
      'accepted',
    );

    expect(claims.listCurrent(owner.id, 'salary')).toHaveLength(2);
  });

  it('rejects a claim value that does not match its declared type', () => {
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const owner = entities.ensureOwner();

    expect(() =>
      claims.create({
        subjectEntityId: owner.id,
        field: 'age',
        valueType: 'integer',
        value: 'not-a-number',
        sourceKind: 'owner_stated',
      }),
    ).toThrow(/invalid claim value/);
  });
});

describe('relationships and evidence lineage', () => {
  it('links evidence to a claim with a source citation', () => {
    const entities = new EntityRepository(db);
    const claims = new ClaimRepository(db);
    const relationships = new RelationshipRepository(db);
    const evidence = new EvidenceRepository(db);
    const vaultRepo = new VaultRepository(db);
    const owner = entities.ensureOwner();
    const org = entities.create('organisation');

    const claim = claims.create(
      {
        subjectEntityId: owner.id,
        field: 'employed_at',
        valueType: 'reference',
        value: org.id,
        sourceKind: 'owner_stated',
      },
      'accepted',
    );
    relationships.create(owner.id, org.id, 'employed_by', claim.id);

    const file = vaultRepo.createVaultFile('notes/payslip.txt');
    const version = vaultRepo.addVersion(file.id, {
      contentHash: 'a'.repeat(64),
      mimeType: 'text/plain',
      sizeBytes: 5,
      origin: 'uploaded',
    });
    const documentId = vaultRepo.createDocument(version.id, 'text/plain');
    vaultRepo.addPage(documentId, 1, 'x'.repeat(64));
    const passage = vaultRepo.addPassage({
      documentId,
      vaultFileVersionId: version.id,
      pageNo: 1,
      startOffset: 0,
      endOffset: 10,
      text: 'salary 60000 EUR',
      textHash: 'x'.repeat(64),
    });
    const item = evidence.createItem('passage', 'x'.repeat(64), passage.id);
    evidence.linkClaimEvidence(claim.id, item.id, 'supports');

    const linked = evidence.listForClaim(claim.id);
    expect(linked).toHaveLength(1);
    expect(linked[0]?.role).toBe('supports');
    expect(linked[0]?.passage?.passageId).toBe(passage.id);
    expect(linked[0]?.passage?.relativePath).toBe('notes/payslip.txt');
  });
});

describe('document ingestion, FTS search, and removal', () => {
  function ingestText(relativePath: string, text: string): { vaultFileId: string } {
    const vaultRepo = new VaultRepository(db);
    const file = vaultRepo.createVaultFile(relativePath);
    const buffer = Buffer.from(text, 'utf8');
    const hash = createHash('sha256').update(buffer).digest('hex');
    const version = vaultRepo.addVersion(file.id, {
      contentHash: hash,
      mimeType: 'text/plain',
      sizeBytes: buffer.length,
      origin: 'uploaded',
    });
    const documentId = vaultRepo.createDocument(version.id, 'text/plain');
    vaultRepo.addPage(documentId, 1, hash);
    vaultRepo.addPassage({
      documentId,
      vaultFileVersionId: version.id,
      pageNo: 1,
      startOffset: 0,
      endOffset: text.length,
      text,
      textHash: hash,
    });
    return { vaultFileId: file.id };
  }

  it('indexes passages for keyword search with citations', () => {
    ingestText('docs/resume.txt', 'Experienced software engineer with TypeScript and SQLite.');

    const search = new SearchRepository(db);
    const hits = search.search('TypeScript');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.relativePath).toBe('docs/resume.txt');
    expect(hits[0]?.versionNo).toBe(1);
    expect(hits[0]?.pageNo).toBe(1);
  });

  it('removes a deleted file from search results (tombstone + index removal)', () => {
    const { vaultFileId } = ingestText(
      'docs/deleteme.txt',
      'This passage contains the word zephyr.',
    );
    const search = new SearchRepository(db);
    expect(search.search('zephyr')).toHaveLength(1);

    const vaultRepo = new VaultRepository(db);
    vaultRepo.tombstoneFile(vaultFileId);

    expect(search.search('zephyr')).toHaveLength(0);
    expect(vaultRepo.getVaultFileById(vaultFileId)?.deletedAt).not.toBeNull();
  });
});

describe('vault store protections', () => {
  it('rejects path traversal in logical file names', () => {
    expect(() => VaultStore.sanitizeRelativePath('../../etc/passwd')).toThrow(/traversal/);
    expect(() => VaultStore.sanitizeRelativePath('/etc/passwd')).toThrow(/traversal/);
    expect(() => VaultStore.sanitizeRelativePath('a/../../b')).toThrow(/traversal/);
    expect(() => VaultStore.sanitizeRelativePath('..')).toThrow(/traversal/);
    expect(VaultStore.sanitizeRelativePath('docs/resume.txt')).toBe('docs/resume.txt');
  });

  it('stores buffers by content hash with deduplication', async () => {
    const store = new VaultStore(join(dir, 'vault2'));
    const a = await store.storeBuffer(Buffer.from('same content'));
    const b = await store.storeBuffer(Buffer.from('same content'));
    expect(a.contentHash).toBe(b.contentHash);
    expect(await store.openBlob(a.contentHash)).not.toBeNull();
  });

  it('rejects unsupported MIME types and extensions', () => {
    expect(isAllowedMimeType('application/pdf')).toBe(true);
    expect(isAllowedMimeType('image/png')).toBe(false);
    expect(isAllowedExtension('resume.pdf')).toBe(true);
    expect(isAllowedExtension('photo.png')).toBe(false);
    expect(MAX_UPLOAD_BYTES).toBeGreaterThan(0);
  });
});

describe('text extraction', () => {
  it('extracts plain text and reports unsupported types honestly', async () => {
    const txt = await extractText(Buffer.from('hello world'), 'text/plain');
    expect(txt.ok).toBe(true);
    if (txt.ok) {
      expect(txt.pages).toEqual([{ pageNo: 1, text: 'hello world' }]);
    }

    const unsupported = await extractText(Buffer.from('x'), 'image/png');
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.reason).toMatch(/unsupported/);
    }
  });

  it('extracts text from a synthetic PDF', async () => {
    const pdf = makePdf('Hello synthetic world');
    const result = await extractText(pdf, 'application/pdf');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pages[0]?.text).toContain('Hello synthetic world');
    }
  });
});
