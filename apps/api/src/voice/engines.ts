import { existsSync } from 'node:fs';
import type { SpeechLanguage } from '@alter-ego/shared';
import type { ProcessRunner } from './command';
import { describeFailure } from './command';

/*
 * The local programs that turn speech into text. Everything around them, such as
 * recording, conversion, choice and stepping in for each other, is the same for all.
 * Another engine is one more entry in `engineSpecs`, or another SpeechEngine when it
 * is not a program that is started once per clip.
 */

export interface SpeechEngine {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  /** It takes a fixed language; the others recognize it themselves. */
  readonly takesLanguage: boolean;
  /** Why it cannot be used now, or null. */
  problem(): string | null;
  transcribe(wavPath: string, language: string): Promise<string>;
}

interface EngineSpec {
  id: string;
  name: string;
  about: string;
  takesLanguage: boolean;
  /** Names of the environment variables with the program and its model. */
  env: { program: string; model: string };
  args(model: string, wavPath: string, language: string): string[];
}

/** In the order in which they are used when the owner has not chosen. */
export const engineSpecs: readonly EngineSpec[] = [
  {
    id: 'parakeet',
    name: 'Parakeet',
    about: 'Fast. Recognizes English and German by itself; use one language per sentence.',
    takesLanguage: false,
    env: { program: 'ALTER_EGO_PARAKEET_PATH', model: 'ALTER_EGO_PARAKEET_MODEL' },
    args: (model, wav) => ['--model', model, '--threads', '8', '--no-prints', '--file', wav],
  },
  {
    id: 'whisper',
    name: 'Whisper',
    about: 'Slower. You can choose the language, if it guesses the wrong one.',
    takesLanguage: true,
    env: { program: 'ALTER_EGO_WHISPER_PATH', model: 'ALTER_EGO_WHISPER_MODEL' },
    args: (model, wav, language) => [
      ...['--model', model, '--language', language, '--no-timestamps', '--file', wav],
    ],
  },
];

const TIMEOUT_MS = 30_000;

export function createEngine(
  spec: EngineSpec,
  env: NodeJS.ProcessEnv,
  runner: ProcessRunner,
): SpeechEngine {
  const program = env[spec.env.program] ?? '';
  const model = env[spec.env.model] ?? '';
  const problem = (): string | null => {
    for (const [name, path] of [
      [spec.env.program, program],
      [spec.env.model, model],
    ] as const) {
      if (path === '') return `${name} is not set`;
      if (!existsSync(path)) return `the file in ${name} does not exist`;
    }
    return null;
  };
  return {
    id: spec.id,
    name: spec.name,
    about: spec.about,
    takesLanguage: spec.takesLanguage,
    problem,
    async transcribe(wavPath, language) {
      const missing = problem();
      if (missing !== null) {
        throw new Error(`${spec.name}: ${missing}`);
      }
      try {
        return (await runner.run(program, spec.args(model, wavPath, language), TIMEOUT_MS)).trim();
      } catch (err) {
        throw new Error(describeFailure(spec.name, err), { cause: err });
      }
    },
  };
}

/** The language from before there was a setting: an environment variable, or recognize it. */
export function defaultLanguage(env: NodeJS.ProcessEnv): SpeechLanguage {
  const given = env['ALTER_EGO_WHISPER_LANGUAGE'];
  return given === 'en' || given === 'de' ? given : 'auto';
}
