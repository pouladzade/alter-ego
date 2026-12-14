import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  MailConnectionRepository,
  SecretRepository,
  MailImportRepository,
  MailDispatchRepository,
  JobSourceRepository,
} from '../src';
import type { DatabaseConnection } from '../src';

let dir: string;
let db: DatabaseConnection;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-mail-connector-storage-'));
  db = openDatabase(join(dir, 'test.sqlite'));
  runMigrations(db, allMigrations);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('mail connection', () => {
  it('creates, connects, and revokes a connection without storing tokens', () => {
    const connections = new MailConnectionRepository(db);
    const created = connections.create({ clientId: 'synthetic-client-id' });
    expect(created.status).toBe('disconnected');
    expect(created.refreshTokenRef).toBeNull();

    const connected = connections.setConnected(created.id, {
      email: 'owner@example.test',
      scopesGranted: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
      ],
      refreshTokenRef: 'secret-1',
    });
    expect(connected?.status).toBe('connected');
    expect(connected?.refreshTokenRef).toBe('secret-1');
    expect(connected?.scopesGranted).toHaveLength(2);

    const revoked = connections.revoke(created.id, 'owner revoked');
    expect(revoked?.status).toBe('revoked');
    expect(revoked?.revokedReason).toBe('owner revoked');
  });
});

describe('secret store records', () => {
  it('stores only nonce + ciphertext and deletes on demand', () => {
    const secrets = new SecretRepository(db);
    const record = secrets.create({
      kind: 'gmail_refresh_token',
      label: 'gmail:conn-1',
      nonce: Buffer.from('0123456789ab').toString('base64'),
      ciphertext: Buffer.from('cipher').toString('base64'),
    });
    expect(secrets.getById(record.id)?.ciphertext).toBe(Buffer.from('cipher').toString('base64'));
    // The plaintext is never part of the row contract.
    expect(JSON.stringify(secrets.getById(record.id))).not.toContain('refresh-token-secret');
    secrets.deleteById(record.id);
    expect(secrets.getById(record.id)).toBeNull();
  });
});

describe('mail import', () => {
  it('records provenance and deduplicates by connection + gmail message id', () => {
    const connections = new MailConnectionRepository(db);
    const imports = new MailImportRepository(db);
    const connection = connections.create({ clientId: 'synthetic-client-id' });

    const imported = imports.create({
      connectionId: connection.id,
      gmailMessageId: 'msg-1',
      gmailThreadId: 'thread-1',
      rfc822MessageId: '<msg-1@mail.example>',
      subject: 'Interview',
      fromAddress: 'recruiter@example.test',
      toAddress: null,
      date: '2026-12-13T00:00:00Z',
      body: 'sanitized body',
      bodySha256: 'a'.repeat(64),
      source: 'thread',
      provenance: 'gmail:msg-1:thread-1',
      grantId: 'grant-1',
    });
    expect(imported.provenance).toBe('gmail:msg-1:thread-1');
    expect(imports.getByGmailMessageId(connection.id, 'msg-1')?.id).toBe(imported.id);

    // Duplicate (same connection + gmail message id) violates the UNIQUE constraint.
    expect(() =>
      imports.create({
        connectionId: connection.id,
        gmailMessageId: 'msg-1',
        gmailThreadId: 'thread-1',
        rfc822MessageId: null,
        subject: 'dup',
        fromAddress: 'a@example.test',
        toAddress: null,
        date: null,
        body: 'dup',
        bodySha256: 'b'.repeat(64),
        source: 'message',
        provenance: 'dup',
        grantId: 'grant-2',
      }),
    ).toThrow();
  });
});

describe('mail dispatch', () => {
  it('records a stable Message-ID before send and marks outcomes', () => {
    const connections = new MailConnectionRepository(db);
    const dispatches = new MailDispatchRepository(db);
    const connection = connections.create({ clientId: 'synthetic-client-id' });

    const created = dispatches.create({
      actionId: 'action-1',
      connectionId: connection.id,
      rfc822MessageId: '<action-1@alter-ego.local>',
      gmailThreadId: 'thread-1',
      inReplyTo: '<msg-1@mail.example>',
      toAddress: 'recruiter@example.test',
      subject: 'Re: Interview',
    });
    expect(created.status).toBe('attempting');
    expect(created.rfc822MessageId).toBe('<action-1@alter-ego.local>');

    const sent = dispatches.markSent(created.id, 'sent-message-id');
    expect(sent?.status).toBe('sent');
    expect(sent?.sentMessageId).toBe('sent-message-id');
    expect(dispatches.getByActionId('action-1')?.id).toBe(created.id);

    // Duplicate (same action + Message-ID) violates the UNIQUE constraint.
    expect(() =>
      dispatches.create({
        actionId: 'action-1',
        connectionId: connection.id,
        rfc822MessageId: '<action-1@alter-ego.local>',
        gmailThreadId: null,
        inReplyTo: null,
        toAddress: 'recruiter@example.test',
        subject: 'dup',
      }),
    ).toThrow();
  });
});

describe('job source (LinkedIn handoff)', () => {
  it('records attempted vs confirmed truthfully and separately', () => {
    const sources = new JobSourceRepository(db);
    const source = sources.create({
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/123',
      title: 'Backend Engineer',
      role: 'backend engineer',
    });
    expect(source.status).toBe('pending_review');
    expect(source.attemptedAt).toBeNull();
    expect(source.confirmedAt).toBeNull();

    const prepared = sources.markPrepared(source.id);
    expect(prepared?.status).toBe('prepared');
    expect(prepared?.attemptedAt).not.toBeNull();

    const handedOff = sources.markHandedOff(source.id);
    expect(handedOff?.status).toBe('handed_off');
    expect(handedOff?.handedOffAt).not.toBeNull();
    // Hand-off records an attempt, never a confirmation.
    expect(handedOff?.confirmedAt).toBeNull();

    const confirmed = sources.markConfirmed(source.id);
    expect(confirmed?.status).toBe('confirmed');
    expect(confirmed?.confirmedAt).not.toBeNull();
  });
});
