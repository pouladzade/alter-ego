import { Logger } from '@nestjs/common';
import { speechChoiceSchema } from '@alter-ego/shared';
import type { SpeechChoice, SpeechLanguage, SpeechSettings, VoiceStatus } from '@alter-ego/shared';
import type { AppMetaRepository } from '@alter-ego/storage';
import type { SpeechEngine } from './engines';
import type { WavConverter } from './wav';

/** Turns one clip into text on this computer. Tests put a fake in its place. */
export interface Transcriber {
  transcribe(audioPath: string): Promise<string>;
  status(): VoiceStatus;
}

const KEY = 'speech';

/**
 * Local speech recognition with more than one engine. The owner chooses one; when it
 * fails, the next one that is set up takes the same clip, so a sentence is not lost.
 */
export class SpeechToText implements Transcriber {
  private readonly log = new Logger('Voice');
  private lastFailure: SpeechSettings['lastFailure'] = null;

  constructor(
    private readonly engines: readonly SpeechEngine[],
    private readonly wav: WavConverter,
    private readonly memory: Pick<AppMetaRepository, 'get' | 'set'>,
    private readonly language: SpeechLanguage = 'auto',
    private readonly clock: () => Date = () => new Date(),
  ) {}

  status(): VoiceStatus {
    if (this.ready().length > 0) {
      return { available: true };
    }
    const [first] = this.engines;
    return {
      available: false,
      reason: `no speech engine is set up${first ? ` (${first.name}: ${first.problem()})` : ''}`,
    };
  }

  async transcribe(audioPath: string): Promise<string> {
    const engines = this.ready();
    if (engines.length === 0) {
      throw new Error(this.status().reason);
    }
    const { language } = this.chosen();
    return this.wav.withWav(audioPath, async (wavPath) => {
      let failure: { engine: SpeechEngine; error: Error } | null = null;
      for (const engine of engines) {
        try {
          const start = performance.now();
          const text = await engine.transcribe(wavPath, engine.takesLanguage ? language : 'auto');
          const ms = Math.round(performance.now() - start);
          // How long, never what was said.
          this.log.debug(`${engine.name} understood ${text.length} characters in ${ms} ms`);
          if (failure) this.remember(failure, engine);
          return text;
        } catch (err) {
          failure ??= { engine, error: err instanceof Error ? err : new Error(String(err)) };
        }
      }
      if (!failure) throw new Error('no speech engine answered');
      this.remember(failure, null);
      throw failure.error;
    });
  }

  settings(): SpeechSettings {
    return {
      engines: this.engines.map((engine) => {
        const reason = engine.problem();
        const { id, name, about, takesLanguage } = engine;
        return { id, name, about, takesLanguage, available: reason === null, reason };
      }),
      chosen: this.chosen(),
      active: this.ready()[0]?.id ?? null,
      lastFailure: this.lastFailure,
    };
  }

  /** Holds from the next sentence on. Returns why it cannot be chosen, or null. */
  choose(choice: SpeechChoice): string | null {
    if (choice.engine !== null) {
      const engine = this.engines.find((e) => e.id === choice.engine);
      if (!engine) return `there is no speech engine "${choice.engine}"`;
      const problem = engine.problem();
      if (problem !== null) return `${engine.name} is not set up: ${problem}`;
    }
    this.memory.set(KEY, JSON.stringify(choice));
    this.lastFailure = null;
    return null;
  }

  /** The engines that can work now: the chosen one first, then the others in their order. */
  private ready(): SpeechEngine[] {
    const { engine: id } = this.chosen();
    const able = this.engines.filter((e) => e.problem() === null);
    return [...able.filter((e) => e.id === id), ...able.filter((e) => e.id !== id)];
  }

  private chosen(): SpeechChoice {
    try {
      return speechChoiceSchema.parse(JSON.parse(this.memory.get(KEY) ?? ''));
    } catch {
      return { engine: null, language: this.language };
    }
  }

  private remember(failed: { engine: SpeechEngine; error: Error }, other: SpeechEngine | null) {
    this.lastFailure = {
      engine: failed.engine.name,
      insteadUsed: other?.name ?? null,
      reason: failed.error.message,
      at: this.clock().toISOString(),
    };
    this.log.error(
      `${failed.error.message}. ${other ? `${other.name} took the sentence.` : 'No other engine could take it.'}`,
    );
  }
}
