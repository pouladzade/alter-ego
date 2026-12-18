import { describe, expect, it } from 'vitest';
import {
  AREAS,
  HISTORY_SCREENS,
  OLDER_SCREENS,
  RAIL,
  areaForScreen,
  hashFor,
  hashForArea,
  parseHash,
} from './navigation';
import type { ScreenId } from './navigation';

describe('parseHash', () => {
  it('opens Home for an empty hash', () => {
    expect(parseHash('')).toEqual({ area: 'home', screen: 'home', unknown: false });
    expect(parseHash('#')).toEqual({ area: 'home', screen: 'home', unknown: false });
    expect(parseHash('#/')).toEqual({ area: 'home', screen: 'home', unknown: false });
  });

  it('opens the first screen of an area and a named screen', () => {
    expect(parseHash('#/home')).toMatchObject({ area: 'home', screen: 'home' });
    expect(parseHash('#/control/tasks')).toMatchObject({ area: 'control', screen: 'tasks' });
    expect(parseHash('#/knowledge/profile')).toMatchObject({
      area: 'knowledge',
      screen: 'profile',
    });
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
      '#/work',
      '#/work/mail-jobs',
      '#/control/nope',
      '#/control/memory',
      '#/control/tasks/extra',
      '#section-chat',
      '#chat',
    ]) {
      expect(parseHash(hash)).toEqual({ area: 'home', screen: 'home', unknown: true });
    }
  });

  it('ignores a trailing slash', () => {
    expect(parseHash('#/control/tasks/')).toMatchObject({ screen: 'tasks', unknown: false });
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
    expect(hashFor('home')).toBe('#/home');
    expect(hashFor('tasks')).toBe('#/control/tasks');
    expect(hashFor('approvals')).toBe('#/needs');
    expect(hashFor('experts')).toBe('#/experts');
  });
});

describe('areas', () => {
  it('has five areas that hold every screen exactly once', () => {
    expect(AREAS.map((a) => a.label)).toEqual([
      'Home',
      'Experts',
      'Knowledge',
      'Control',
      'Needs you',
    ]);
    const all: ScreenId[] = AREAS.flatMap((a) => [...a.screens]);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(17);
    expect(areaForScreen('activity')).toBe('control');
    expect(areaForScreen('memory')).toBe('knowledge');
  });
});

describe('RAIL', () => {
  it('reaches every screen exactly once, besides experts, settings and the older pages', () => {
    const covered = RAIL.flatMap((group) => group.links.flatMap((l) => l.covers));
    const all = AREAS.flatMap((area) => area.screens).filter(
      (screen) => screen !== 'experts' && screen !== 'settings' && !OLDER_SCREENS.includes(screen),
    );
    expect([...covered].sort()).toEqual([...all].sort());
    expect(new Set(covered).size).toBe(covered.length);
  });

  it('keeps the older pages out of the rail, and they still open', () => {
    const covered = RAIL.flatMap((group) => group.links.flatMap((l) => l.covers));
    for (const screen of OLDER_SCREENS) {
      expect(covered).not.toContain(screen);
      expect(parseHash(hashFor(screen))).toMatchObject({ screen, unknown: false });
    }
  });

  it('opens History on its first screen and marks it for all of its tabs', () => {
    const history = RAIL.flatMap((g) => g.links).find((l) => l.label === 'History');
    expect(history?.screen).toBe('tasks');
    expect(history?.covers).toEqual(HISTORY_SCREENS);
  });

  it('leaves the experts group to the installed experts', () => {
    expect(RAIL.find((g) => g.id === 'experts')?.links).toEqual([]);
  });
});
