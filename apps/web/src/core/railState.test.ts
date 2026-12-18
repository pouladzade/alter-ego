import { describe, expect, it } from 'vitest';
import { foldedView } from '../components/Rail';
import type { RailItem } from '../components/Rail';
import { parseFolded } from './railState';

const item = (key: string, extra: Partial<RailItem> = {}): RailItem => ({
  key,
  label: key,
  href: `#/${key}`,
  current: false,
  tip: '',
  ...extra,
});

describe('parseFolded', () => {
  it('reads a stored list and ignores anything else', () => {
    expect(parseFolded('["experts","control"]')).toEqual(['experts', 'control']);
    expect(parseFolded('["experts",3]')).toEqual(['experts']);
    expect(parseFolded('not json')).toEqual([]);
    expect(parseFolded('{"a":1}')).toEqual([]);
    expect(parseFolded(null)).toEqual([]);
  });
});

describe('foldedView', () => {
  it('keeps only the open place and says what works or waits inside', () => {
    const view = foldedView([
      item('email'),
      item('jobs', { current: true, working: true }),
      item('network', { working: true }),
    ]);
    expect(view.visible.map((i) => i.key)).toEqual(['jobs']);
    expect(view.note).toBe('2 working');
  });

  it('counts what waits and is silent when nothing does', () => {
    expect(foldedView([item('a', { count: 2 }), item('b', { count: 1 })]).note).toBe('3 waiting');
    expect(foldedView([item('a'), item('b')])).toEqual({ visible: [], note: null });
  });
});
