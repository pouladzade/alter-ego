import type { AgentEvent } from '@alter-ego/shared';
import { isTalk } from '../components/conversation';
import { getVoiceMode, subscribeVoice } from '../core/voiceActivity';
import { readAloud } from './readAloud';
import { soundOn } from './soundSetting';
import { speakable } from './speakable';

/*
 * Reads aloud what the clone says to the owner: answers, and also what it reports by itself
 * when an expert has finished. One after the other, on every page.
 */

/** A message that arrives later than this, for example after the laptop slept, is only shown. */
const FRESH_MS = 5 * 60_000;

export interface ReaderDeps {
  read: (text: string) => Promise<void>;
  /** The owner wants to hear replies. */
  wanted: () => boolean;
  /** Resolves when the microphone is not recording. */
  microphoneFree: () => Promise<void>;
  /** Runs the work unless another window of the app already does it for this message. */
  once: (id: number, work: () => Promise<void>) => Promise<void>;
  now: () => number;
}

export class MessageReader {
  private readonly from: number;
  private lastId = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly deps: ReaderDeps,
    private readonly onProblem: (problem: string | null) => void = () => undefined,
  ) {
    // What was said before the page was opened is history.
    this.from = deps.now();
  }

  /** Takes the whole feed each time and reads what is new in it. */
  take(events: readonly AgentEvent[]): void {
    for (const event of events) {
      if (event.id <= this.lastId) continue;
      this.lastId = event.id;
      const said = Date.parse(event.at);
      const fresh = said >= this.from && this.deps.now() - said < FRESH_MS;
      if (event.type === 'assistant' && isTalk(event) && fresh && this.deps.wanted()) {
        this.queue = this.queue.then(() => this.readOne(event));
      }
    }
  }

  /** Resolves when everything that was said until now has been read. */
  finished(): Promise<void> {
    return this.queue;
  }

  private async readOne(event: AgentEvent): Promise<void> {
    await this.deps.microphoneFree();
    // Turned off while this message waited.
    if (!this.deps.wanted()) return;
    try {
      await this.deps.once(event.id, () => this.deps.read(speakable(event.text)));
      this.onProblem(null);
    } catch (problem) {
      this.onProblem(problem instanceof Error ? problem.message : String(problem));
    }
  }
}

function microphoneFree(): Promise<void> {
  if (getVoiceMode() !== 'listening') return Promise.resolve();
  return new Promise((resolve) => {
    const stop = subscribeVoice(() => {
      if (getVoiceMode() === 'listening') return;
      stop();
      resolve();
    });
  });
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const HIDDEN_WAITS_MS = 500;
/** A message is claimed at least this long, so that a short one is not read again by a slower window. */
const CLAIM_MS = 3000;

/** Several open windows get the same message; the one the owner looks at comes first. */
async function oncePerBrowser(id: number, work: () => Promise<void>): Promise<void> {
  if (document.hidden) await pause(HIDDEN_WAITS_MS);
  await new Promise<void>((resolve, reject) => {
    navigator.locks
      .request(`alter-ego-read-${id}`, { ifAvailable: true }, async (lock) => {
        if (lock === null) {
          resolve();
          return;
        }
        const claimed = pause(CLAIM_MS);
        // Another window may still read the message before.
        await navigator.locks.request('alter-ego-reading', work).then(resolve, reject);
        await claimed;
      })
      .catch(reject);
  });
}

export const browserDeps: ReaderDeps = {
  read: readAloud,
  wanted: soundOn,
  microphoneFree,
  once: oncePerBrowser,
  now: () => Date.now(),
};
