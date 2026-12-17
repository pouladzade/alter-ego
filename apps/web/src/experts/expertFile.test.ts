import { describe, expect, it } from 'vitest';
import { newPath, problemsIn, purposeOf, sameFiles, sourceFrom } from './expertFile';

const files = [
  {
    path: 'manifest.json',
    text: JSON.stringify({
      expert: {
        tasks: [
          { id: 'find', title: 'Find people', input: 'tasks/a.json', result: 'tasks/b.json' },
        ],
        settings: 'settings.json',
        reports: ['reports/r.json'],
      },
    }),
  },
  { path: 'content/instructions.md', text: 'Look.' },
];

describe('the files of an expert', () => {
  it('says what each file is for', () => {
    expect(purposeOf('content/tasks/a.json', files)).toContain(
      'form you fill in for "Find people"',
    );
    expect(purposeOf('content/tasks/b.json', files)).toContain('reports back');
    expect(purposeOf('content/settings.json', files)).toContain('Settings');
    expect(purposeOf('content/reports/r.json', files)).toContain('Reports');
    expect(purposeOf('content/other.md', files)).toContain('Not used');
    expect(purposeOf('content/tasks/a.json', [{ path: 'manifest.json', text: '{' }])).toContain(
      'Not used',
    );
  });

  it('marks the file a problem belongs to', () => {
    expect(problemsIn('content/tasks/a.json', ['tasks/a.json: not valid JSON'])).toBe(true);
    expect(problemsIn('content/tasks/a.json', ['tasks/a.json.type: wrong'])).toBe(true);
    expect(problemsIn('manifest.json', ['manifest.expert.id: wrong'])).toBe(true);
    expect(problemsIn('content/tasks/b.json', ['tasks/a.json: not valid JSON'])).toBe(false);
  });

  it('puts new files under content and refuses odd names', () => {
    expect(newPath('tasks/new.json', files)).toEqual({ path: 'content/tasks/new.json' });
    expect(newPath('content/a.md', files)).toEqual({ path: 'content/a.md' });
    for (const bad of ['', '../x', 'a b.md', '.hidden', 'instructions.md']) {
      expect(newPath(bad, files)).toHaveProperty('error');
    }
    expect(sameFiles(files, [...files].reverse())).toBe(true);
    expect(sameFiles(files, files.slice(1))).toBe(false);
  });

  it('reads one packed file, or a folder without its hidden files', async () => {
    expect(await sourceFrom([new File(['hi'], 'a.expert')])).toEqual({ archive: btoa('hi') });
    const inFolder = (path: string): File =>
      Object.defineProperty(new File(['x'], 'x'), 'webkitRelativePath', { value: path });
    expect(await sourceFrom([inFolder('net/manifest.json'), inFolder('net/.git/config')])).toEqual({
      files: [{ path: 'net/manifest.json', text: 'x' }],
    });
  });
});
