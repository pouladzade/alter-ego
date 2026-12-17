import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { SpokenLanguage } from '@alter-ego/shared';
import { LocalWorker } from './local-worker';
import type { WorkerLog } from './local-worker';

/*
 * The local programs that turn replies into speech. Cutting a reply into sentences,
 * playing them, the choice and the browser's voice as a stand-in are the same for all.
 * Another voice is one more entry in `speakerSpecs` with a program in `apps/api/workers`,
 * or another Speaker when it works differently.
 */

export interface Speaker {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  /** Why it cannot be used now, or null. */
  problem(): string | null;
  /** Gets ready ahead of the first sentence. */
  prepare(): Promise<void>;
  /** One or two sentences as a WAV file. */
  speak(text: string, language: SpokenLanguage, signal?: AbortSignal): Promise<Buffer>;
  /** Gives back the memory it uses; the next sentence starts it again. */
  stop(): void;
}

interface SpeakerSpec {
  id: string;
  name: string;
  about: string;
  /** Names of the environment variables with the Python program and the model folder. */
  env: { program: string; model: string };
  worker: string;
}

/** In the order in which they are used when the owner has not chosen. */
export const speakerSpecs: readonly SpeakerSpec[] = [
  {
    id: 'chatterbox',
    name: 'Chatterbox',
    about: 'Natural voice for English and German. After a break it needs a moment to get ready.',
    env: { program: 'ALTER_EGO_CHATTERBOX_PYTHON', model: 'ALTER_EGO_CHATTERBOX_MODEL' },
    worker: 'chatterbox.py',
  },
];

const WORKERS = join(__dirname, '..', '..', 'workers');

export function createSpeaker(
  spec: SpeakerSpec,
  env: NodeJS.ProcessEnv,
  workers: string = WORKERS,
  log: WorkerLog | null = null,
): Speaker {
  const program = env[spec.env.program] ?? '';
  const model = env[spec.env.model] ?? '';
  const worker = new LocalWorker({
    name: spec.name,
    command: program,
    // -I: only the installed program counts, not the folder the app was started in.
    args: ['-I', join(workers, spec.worker), model],
    // Not the app's whole environment, and never a download.
    env: {
      PATH: env['PATH'],
      HOME: env['HOME'],
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
    },
    log,
  });
  const problem = (): string | null => {
    for (const [name, path] of [
      [spec.env.program, program],
      [spec.env.model, model],
    ] as const) {
      if (path === '') return `${name} is not set`;
      if (!existsSync(path)) return `what ${name} names does not exist`;
    }
    return null;
  };
  return {
    id: spec.id,
    name: spec.name,
    about: spec.about,
    problem,
    prepare: () => worker.prepare(),
    async speak(text, language, signal) {
      const { wav } = await worker.ask({ text, language }, signal);
      if (typeof wav !== 'string') throw new Error(`${spec.name}: it sent no sound`);
      return Buffer.from(wav, 'base64');
    },
    stop: () => worker.stop(),
  };
}
