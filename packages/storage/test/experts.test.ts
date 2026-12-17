import { describe, it, expect } from 'vitest';
import {
  allMigrations,
  openDatabase,
  runMigrations,
  ExpertRepository,
  LimitRuleRepository,
} from '../src';

describe('migration 015: experts', () => {
  it('starts the one total from the limits stored today', () => {
    const db = openDatabase(':memory:');
    runMigrations(
      db,
      allMigrations.filter((m) => m.version <= 14),
    );
    db.prepare(
      'UPDATE agent_settings SET daily_cap = 7, pacing_seconds = 90, break_after = 4, break_minutes = 20 WHERE id = 1',
    ).run();
    runMigrations(db, allMigrations);
    const rule = new LimitRuleRepository(db).get('*', 'outgoing');
    expect(rule?.source).toBe('start');
    expect(rule?.rule).toEqual({
      expert: '*',
      effect: 'outgoing',
      mode: 'alone',
      perDay: 7,
      minSecondsBetween: 90,
      breakAfter: { count: 4, minutes: 20 },
    });
  });

  it('keeps the same numbers as the defaults of today', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    expect(new LimitRuleRepository(db).get('*', 'outgoing')?.rule).toMatchObject({
      perDay: 20,
      minSecondsBetween: 60,
      breakAfter: { count: 10, minutes: 15 },
    });
  });
});

describe('expert repositories', () => {
  const setup = () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    return { experts: new ExpertRepository(db), rules: new LimitRuleRepository(db) };
  };

  it('keeps the switch of an expert that is seen again', () => {
    const { experts } = setup();
    expect(experts.ensure('a', true, 't1').on).toBe(true);
    experts.setOn('a', false, 't2');
    expect(experts.ensure('a', true, 't3').on).toBe(false);
    expect(experts.ensure('b', false, 't3').on).toBe(false);
  });

  it('remembers a version by its hash', () => {
    const { experts } = setup();
    experts.ensure('a', true, 't1');
    expect(experts.recordVersion('a', '1.0.0', 'h1', 't1')).toBe(true);
    expect(experts.recordVersion('a', '1.0.0', 'h1', 't2')).toBe(false);
    expect(experts.recordVersion('a', '1.0.0', 'h2', 't3')).toBe(true);
    expect(experts.versions('a').map((v) => v.contentHash)).toEqual(['h1', 'h2']);
  });

  it('saves settings and replaces them', () => {
    const { experts } = setup();
    experts.ensure('a', true, 't1');
    expect(experts.getSettings('a')).toBeNull();
    experts.saveSettings('a', { x: 1 }, 't1');
    experts.saveSettings('a', { x: 2 }, 't2');
    expect(experts.getSettings('a')).toEqual({ x: 2 });
  });

  it('stores rules per expert and returns an expert’s own and the rules for all', () => {
    const { rules } = setup();
    rules.put('a', 'pay', { mode: 'ask' }, 'owner', 't1');
    rules.put('b', 'pay', { mode: 'blocked' }, 'owner', 't1');
    rules.put('a', 'pay', { mode: 'alone', money: { currency: 'EUR', perDay: 5 } }, 'owner', 't2');
    const seen = rules.forExpert('a').map((s) => [s.rule.expert, s.rule.effect, s.rule.mode]);
    expect(seen).toEqual([
      ['*', 'outgoing', 'alone'],
      ['a', 'pay', 'alone'],
    ]);
    expect(rules.remove('a', 'pay')).toBe(true);
    expect(rules.get('a', 'pay')).toBeNull();
  });
});
