import { describe, it, expect } from 'vitest';
import { openDatabase, runMigrations, allMigrations, SecretsRepository } from '../src';

function fixture() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  return { db, repo: new SecretsRepository(db) };
}

describe('vault_secret schema and SecretsRepository', () => {
  it('lists by name case-insensitively, newest stable per name by id', () => {
    const { repo } = fixture();
    repo.create({ id: 'a', name: 'zebra', site: null, nonce: '00', ciphertext: 'AA' });
    repo.create({ id: 'b', name: 'Apple', site: 'apple.com', nonce: '00', ciphertext: 'AA' });
    repo.create({ id: 'c', name: 'banana', site: null, nonce: '00', ciphertext: 'AA' });

    expect(repo.list().map((r) => r.name)).toEqual(['Apple', 'banana', 'zebra']);
  });

  it('round-trips create, get, update and delete without ever touching plaintext', () => {
    const { repo } = fixture();
    const created = repo.create({
      id: 's1',
      name: 'Bank',
      site: 'https://bank.example',
      nonce: 'abcdef',
      ciphertext: 'c2VhbGVk',
    });
    expect(created).toMatchObject({ id: 's1', name: 'Bank', site: 'https://bank.example' });
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBe(created.createdAt);

    expect(repo.get('s1')?.ciphertext).toBe('c2VhbGVk');
    expect(repo.get('missing')).toBeNull();

    const updated = repo.update('s1', {
      name: 'Bank 2',
      site: null,
      nonce: 'fedcba',
      ciphertext: 'bmV3',
    });
    expect(updated?.name).toBe('Bank 2');
    expect(updated?.site).toBeNull();
    expect(updated?.nonce).toBe('fedcba');

    expect(repo.update('missing', { name: 'x', site: null, nonce: '00', ciphertext: 'AA' })).toBe(
      null,
    );

    expect(repo.delete('s1')).toBe(true);
    expect(repo.delete('s1')).toBe(false);
    expect(repo.get('s1')).toBeNull();
  });
});
