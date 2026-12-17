import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkFiles, packExpert, unpackExpert } from '../src/experts/expert-archive';
import { loadExpertFiles, loadExpertFolder } from '../src/experts/expert-loader';

const NETWORK = join(__dirname, '../../../experts/network');
const dir = mkdtempSync(join(tmpdir(), 'alter-ego-archive-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function network(): Map<string, Buffer> {
  const loaded = loadExpertFolder(NETWORK);
  if (!loaded.ok) throw new Error(loaded.problems.join('\n'));
  return loaded.files;
}

const tar = (...args: string[]): Buffer => execFileSync('tar', args, { cwd: dir });

describe('the .expert file', () => {
  it('comes back as the same expert, with manifest.json first and always the same bytes', () => {
    const files = network();
    const packed = packExpert(files);
    expect(packed.subarray(0, 13).toString()).toBe('manifest.json');
    expect(packExpert(new Map([...files].reverse())).equals(packed)).toBe(true);
    const back = unpackExpert(packed);
    expect(back.problems).toEqual([]);
    const loaded = loadExpertFiles(back.files);
    const original = loadExpertFolder(NETWORK);
    expect(loaded.ok && original.ok && loaded.expert.contentHash).toBe(
      original.ok && original.expert.contentHash,
    );
  });

  it('is an ordinary archive: tar opens it, and what tar packs can be installed', () => {
    writeFileSync(join(dir, 'network.expert'), packExpert(network()));
    expect(tar('-xOf', 'network.expert', 'content/instructions.md')).toEqual(
      readFileSync(join(NETWORK, 'content/instructions.md')),
    );
    cpSync(NETWORK, join(dir, 'network'), { recursive: true });
    for (const format of ['gnu', 'pax', 'ustar']) {
      for (const what of [['network'], ['-C', 'network', '.']]) {
        const { files, problems } = unpackExpert(tar('-cf', '-', `--format=${format}`, ...what));
        expect(problems).toEqual([]);
        expect([...files.keys()].sort()).toEqual([...network().keys()].sort());
      }
    }
  });

  it('refuses links, paths outside, files that are not text, and damaged archives', () => {
    const files = network();
    const packed = packExpert(files);
    expect(unpackExpert(Buffer.from('hello')).problems[0]).toMatch(/not an \.expert file/);
    expect(unpackExpert(Buffer.alloc(0)).problems).toHaveLength(1);
    expect(unpackExpert(packed.subarray(0, packed.length - 1024)).problems[0]).toMatch(/cut off/);
    const damaged = Buffer.from(packed);
    damaged[3] = 0x58;
    expect(unpackExpert(damaged).problems[0]).toMatch(/not an \.expert file/);

    symlinkSync('/etc/hostname', join(dir, 'link.md'));
    expect(unpackExpert(tar('-cf', '-', 'link.md')).problems[0]).toMatch(/no links/);

    for (const path of [
      '../x',
      'content/../../x',
      '/etc/x',
      'content/.x',
      'other.md',
      'content/',
    ]) {
      expect(checkFiles(new Map([[path, Buffer.from('a')]]))).toHaveLength(1);
    }
    expect(checkFiles(new Map([['content/a.md', Buffer.from([0xff, 0xfe])]]))[0]).toMatch(/text/);
    expect(checkFiles(new Map([['content/a.md', Buffer.alloc(1_000_001, 97)]]))[0]).toMatch(/1 MB/);
  });
});
