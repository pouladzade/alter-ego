import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@alter-ego/shared';
import { MessageReader } from './messageReader';
import type { ReaderDeps } from './messageReader';

const OPENED = Date.parse('2026-12-17T20:00:00.000Z');

function event(id: number, text: string, more: Partial<AgentEvent> = {}): AgentEvent {
  const at = new Date(OPENED + id * 1000).toISOString();
  return { id, at, type: 'assistant', text, taskId: null, data: null, ...more };
}

function setup(more: Partial<ReaderDeps> = {}) {
  const read: string[] = [];
  const problems: (string | null)[] = [];
  const time = { now: OPENED };
  const sound = { on: true };
  const reader = new MessageReader(
    {
      read: (text) => {
        read.push(text);
        return Promise.resolve();
      },
      wanted: () => sound.on,
      microphoneFree: () => Promise.resolve(),
      once: (_id, work) => work(),
      now: () => time.now,
      ...more,
    },
    (p) => problems.push(p),
  );
  return { reader, read, problems, time, sound };
}

describe('MessageReader', () => {
  it('reads the answer and also the report that comes later by itself', async () => {
    const t = setup();
    const answer = event(1, 'I told the agent.');
    t.reader.take([answer]);
    t.reader.take([answer, event(2, 'It is done. Joined 9 groups.')]);
    await t.reader.finished();
    expect(t.read).toEqual(['I told the agent.', 'It is done. Joined 9 groups.']);
  });

  it('leaves out history, steps of a task and what the owner wrote', async () => {
    const t = setup();
    t.reader.take([
      event(1, 'Old.', { at: '2026-12-17T19:00:00.000Z' }),
      event(2, 'Looking at the page.', { taskId: 'task-1' }),
      event(3, 'Hello', { type: 'owner' }),
      event(4, 'Hello to you.'),
    ]);
    await t.reader.finished();
    expect(t.read).toEqual(['Hello to you.']);
  });

  it('does not read hours later what was said while the laptop slept', async () => {
    const t = setup();
    t.time.now += 3 * 3_600_000;
    t.reader.take([event(1, 'Done.')]);
    await t.reader.finished();
    expect(t.read).toEqual([]);
  });

  it('never reads one message over another', async () => {
    let going = 0;
    let most = 0;
    const t = setup({
      read: async () => {
        going += 1;
        most = Math.max(most, going);
        await new Promise((resolve) => setTimeout(resolve, 5));
        going -= 1;
      },
    });
    t.reader.take([event(1, 'One.'), event(2, 'Two.'), event(3, 'Three.')]);
    await t.reader.finished();
    expect(most).toBe(1);
  });

  it('waits for the microphone, and says nothing when the sound was turned off meanwhile', async () => {
    let free: () => void = () => undefined;
    const t = setup({ microphoneFree: () => new Promise((resolve) => (free = resolve)) });
    t.reader.take([event(1, 'One.')]);
    await Promise.resolve();
    expect(t.read).toEqual([]);
    free();
    await t.reader.finished();
    expect(t.read).toEqual(['One.']);
    t.reader.take([event(2, 'Two.')]);
    await Promise.resolve();
    t.sound.on = false;
    free();
    await t.reader.finished();
    expect(t.read).toEqual(['One.']);
  });

  it('goes on after a message that could not be read', async () => {
    const t = setup({
      read: (text) => (text === 'One.' ? Promise.reject(new Error('no voice')) : Promise.resolve()),
    });
    t.reader.take([event(1, 'One.'), event(2, 'Two.')]);
    await t.reader.finished();
    expect(t.problems).toEqual(['no voice', null]);
  });
});
