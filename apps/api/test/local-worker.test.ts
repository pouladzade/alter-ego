import { afterEach, describe, expect, it } from 'vitest';
import { LocalWorker } from '../src/voice/local-worker';

/** A real program that stays running, made of a few lines of JavaScript. */
const program = (onRequest: string, start = `say({ ready: true });`): string => `
  const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
  let count = 0;
  ${start}
  require('node:readline').createInterface({ input: process.stdin })
    .on('line', (line) => { const request = JSON.parse(line); count += 1; ${onRequest} })
    .on('close', () => process.exit(0));
`;
const ECHO = `say({ text: request.text, count, pid: process.pid });`;

const workers: LocalWorker[] = [];
afterEach(() => workers.splice(0).forEach((w) => w.stop()));

function worker(script: string, more: object = {}): LocalWorker {
  const made = new LocalWorker({
    name: 'Tester',
    command: process.execPath,
    args: ['-e', script],
    env: {},
    ...more,
  });
  workers.push(made);
  return made;
}
const alive = (pid: unknown): boolean => {
  try {
    process.kill(pid as number, 0);
    return true;
  } catch {
    return false;
  }
};

describe('a local program that stays running', () => {
  it('starts once and answers one request after the other', async () => {
    const w = worker(program(`setTimeout(() => { ${ECHO} }, 20);`));
    await w.prepare();
    const answers = await Promise.all(['a', 'b', 'c'].map((text) => w.ask({ text })));
    expect(answers.map((a) => [a['text'], a['count']])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
  });

  it('never sends a request that was called off while it waited', async () => {
    const w = worker(program(`setTimeout(() => { ${ECHO} }, 20);`));
    const off = new AbortController();
    const first = w.ask({ text: 'a' });
    const second = w.ask({ text: 'b' }, off.signal);
    const third = w.ask({ text: 'c' });
    off.abort();
    await expect(second).rejects.toThrow();
    await first;
    expect(await third).toMatchObject({ text: 'c', count: 2 });
  });

  it('ends after a break and starts again with the next request', async () => {
    const w = worker(program(ECHO), { idleMs: 30 });
    const { pid } = await w.ask({ text: 'a' });
    await expect.poll(() => alive(pid)).toBe(false);
    const again = await w.ask({ text: 'b' });
    expect(again).toMatchObject({ text: 'b', count: 1 });
    expect(again['pid']).not.toBe(pid);
  });

  it('says in words why it failed, and starts clean afterwards', async () => {
    const w = worker(
      program(`if (request.text === 'big') say({ error: 'OutOfMemoryError' }); else ${ECHO}`),
    );
    await expect(w.ask({ text: 'big' })).rejects.toThrow(
      'Tester: the graphics card has not enough free memory',
    );
    expect(await w.ask({ text: 'small' })).toMatchObject({ text: 'small', count: 1 });
  });

  it.each([
    ['ends while it starts', program('', 'process.exit(3);'), {}, 'it ended by itself (3)'],
    ['never gets ready', program('', ''), { startTimeoutMs: 60 }, 'did not answer in time'],
    ['writes nonsense', program('', `console.log('hello');`), {}, 'cannot be read'],
    ['is not there', '', { command: '/nowhere/python' }, 'its program was not found'],
  ])('reports a program that %s', async (_name, script, more, reason) => {
    await expect(worker(script, more).ask({ text: 'a' })).rejects.toThrow(reason);
  });

  it('gives up on an answer that does not come', async () => {
    const w = worker(program(''), { answerTimeoutMs: 60 });
    await expect(w.ask({ text: 'a' })).rejects.toThrow('did not answer in time');
  });
});

describe('what a local program leaves in the log', () => {
  it('writes its start, its answers, and on failure its last lines', async () => {
    const lines: { level: string; message: string; data?: Record<string, unknown> }[] = [];
    const w = worker(
      program(
        `process.stderr.write('loading weights\\n'); if (request.text === 'x') { process.stderr.write('CUDA out of memory\\n'); process.exit(7); } say({ ok: true });`,
      ),
      {
        log: (level: string, message: string, more?: { data?: Record<string, unknown> }) =>
          lines.push({ level, message, ...(more?.data ? { data: more.data } : {}) }),
      },
    );
    await w.ask({ text: 'a' });
    await expect(w.ask({ text: 'x' })).rejects.toThrow('it ended by itself (7)');
    expect(lines.map((l) => `${l.level} ${l.message}`)).toEqual([
      'info Tester starting',
      'info Tester ready',
      'debug Tester answered',
      'warn Tester failed: it ended by itself (7)',
    ]);
    expect(lines.at(-1)?.data?.['lastLines']).toEqual([
      'loading weights',
      'loading weights',
      'CUDA out of memory',
    ]);
  });
});
