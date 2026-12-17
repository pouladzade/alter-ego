import { describe, expect, it } from 'vitest';
import { AREAS, areaForScreen, hashFor, hashForArea, parseHash } from './navigation';
import type { ScreenId } from './navigation';

describe('parseHash', () => {
  it('opens the Agent board for an empty hash', () => {
    expect(parseHash('')).toEqual({ area: 'work', screen: 'agent', unknown: false });
    expect(parseHash('#')).toEqual({ area: 'work', screen: 'agent', unknown: false });
    expect(parseHash('#/')).toEqual({ area: 'work', screen: 'agent', unknown: false });
  });

  it('opens the first screen of an area and a named screen', () => {
    expect(parseHash('#/work')).toMatchObject({ area: 'work', screen: 'agent' });
    expect(parseHash('#/work/chat')).toMatchObject({ area: 'work', screen: 'chat' });
    expect(parseHash('#/work/mail-jobs')).toMatchObject({ area: 'work', screen: 'mail-jobs' });
    expect(parseHash('#/knowledge/cases')).toMatchObject({ area: 'knowledge', screen: 'cases' });
    expect(parseHash('#/control/settings')).toMatchObject({ area: 'control', screen: 'settings' });
    expect(parseHash('#/needs')).toMatchObject({ area: 'needs', screen: 'approvals' });
    expect(parseHash('#/needs/approvals')).toMatchObject({ screen: 'approvals' });
  });

  it('leaves everything behind #/experts to the experts area', () => {
    expect(parseHash('#/experts')).toEqual({ area: 'experts', screen: 'experts', unknown: false });
    expect(parseHash('#/experts/shopping/limits')).toEqual({
      area: 'experts',
      screen: 'experts',
      unknown: false,
    });
  });

  it('shows the start page for hashes it does not know and marks them', () => {
    for (const hash of [
      '#/nope',
      '#/work/nope',
      '#/work/memory',
      '#/work/chat/extra',
      '#section-chat',
      '#chat',
    ]) {
      expect(parseHash(hash)).toEqual({ area: 'work', screen: 'agent', unknown: true });
    }
  });

  it('ignores a trailing slash', () => {
    expect(parseHash('#/work/chat/')).toMatchObject({ screen: 'chat', unknown: false });
  });
});

describe('hashFor', () => {
  it('round-trips every screen of every area', () => {
    for (const area of AREAS) {
      for (const screen of area.screens) {
        const route = parseHash(hashFor(screen));
        expect(route).toEqual({ area: area.id, screen, unknown: false });
      }
      expect(parseHash(hashForArea(area.id)).area).toBe(area.id);
    }
  });

  it('uses the short form for the first screen of an area', () => {
    expect(hashFor('agent')).toBe('#/work');
    expect(hashFor('chat')).toBe('#/work/chat');
    expect(hashFor('approvals')).toBe('#/needs');
    expect(hashFor('experts')).toBe('#/experts');
  });
});

describe('areas', () => {
  it('has five areas that hold every screen exactly once', () => {
    expect(AREAS.map((a) => a.label)).toEqual([
      'Work',
      'Experts',
      'Knowledge',
      'Control',
      'Needs you',
    ]);
    const all: ScreenId[] = AREAS.flatMap((a) => [...a.screens]);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(11);
    expect(areaForScreen('activity')).toBe('control');
    expect(areaForScreen('memory')).toBe('knowledge');
  });
});
