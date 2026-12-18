import { Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  BROWSER_SPEAKER,
  DEFAULT_SPEAKING_SPEED,
  speakerChoiceSchema,
  speakingSpeedSchema,
} from '@alter-ego/shared';
import type {
  SpeakerChoice,
  SpeakerView,
  SpeakingSettings,
  SpeakingSpeed,
  SpokenLanguage,
} from '@alter-ego/shared';
import type { AppMetaRepository } from '@alter-ego/storage';
import type { Speaker } from './speakers';

const KEY = 'speaking';
const SPEED_KEY = 'speaking-speed';
/** After a failure the browser's voice reads for this long, so that no reply waits for a broken start. */
const REST_MS = 5 * 60_000;

const BROWSER: SpeakerView = {
  id: BROWSER_SPEAKER,
  name: "The browser's voice",
  about: 'Sounds robotic, but is always ready and needs no memory.',
  available: true,
  reason: null,
};

/**
 * Reads replies aloud with more than one voice. The owner chooses one. When a local voice
 * fails, the page goes on with the browser's voice from the same sentence.
 */
export class TextToSpeech implements OnModuleDestroy {
  private readonly log = new Logger('Voice');
  private lastFailure: SpeakingSettings['lastFailure'] = null;

  constructor(
    private readonly speakers: readonly Speaker[],
    private readonly memory: Pick<AppMetaRepository, 'get' | 'set'>,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  onModuleDestroy(): void {
    for (const speaker of this.speakers) speaker.stop();
  }

  settings(): SpeakingSettings {
    return {
      speakers: [
        ...this.speakers.map((speaker) => {
          const reason = speaker.problem();
          const { id, name, about } = speaker;
          return { id, name, about, available: reason === null, reason };
        }),
        BROWSER,
      ],
      chosen: this.chosen(),
      active: this.active()?.id ?? BROWSER_SPEAKER,
      speed: this.speed(),
      lastFailure: this.lastFailure,
    };
  }

  /** Holds for every voice from the next sentence on; the page plays the sound at this speed. */
  setSpeed(choice: SpeakingSpeed): void {
    this.memory.set(SPEED_KEY, JSON.stringify(choice));
  }

  private speed(): number {
    try {
      return speakingSpeedSchema.parse(JSON.parse(this.memory.get(SPEED_KEY) ?? '')).speed;
    } catch {
      return DEFAULT_SPEAKING_SPEED;
    }
  }

  /** Holds from the next reply on. Returns why it cannot be chosen, or null. */
  choose(choice: SpeakerChoice): string | null {
    if (choice.speaker !== null && choice.speaker !== BROWSER_SPEAKER) {
      const speaker = this.speakers.find((s) => s.id === choice.speaker);
      if (!speaker) return `there is no voice "${choice.speaker}"`;
      const problem = speaker.problem();
      if (problem !== null) return `${speaker.name} is not set up: ${problem}`;
    }
    this.memory.set(KEY, JSON.stringify(choice));
    this.lastFailure = null;
    const active = this.active();
    for (const speaker of this.speakers) if (speaker !== active) speaker.stop();
    return null;
  }

  /** Loads the voice while the reply is still being written. A failure shows when it is used. */
  async prepare(): Promise<void> {
    const speaker = this.active();
    if (!speaker || this.resting()) return;
    await speaker.prepare().catch((error: unknown) => this.failed(speaker, error));
  }

  /**
   * The sound of one or two sentences, or null when the browser's voice is to read them,
   * also because the local voice just failed. Only a request that was called off throws.
   */
  async speak(
    text: string,
    language: SpokenLanguage,
    signal?: AbortSignal,
  ): Promise<Buffer | null> {
    const speaker = this.active();
    if (!speaker || this.resting()) return null;
    try {
      return await speaker.speak(text, language, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      this.failed(speaker, error);
      return null;
    }
  }

  private active(): Speaker | null {
    const { speaker: id } = this.chosen();
    if (id === BROWSER_SPEAKER) return null;
    const able = this.speakers.filter((s) => s.problem() === null);
    return able.find((s) => s.id === id) ?? able[0] ?? null;
  }

  private resting(): boolean {
    return (
      this.lastFailure !== null &&
      this.clock().getTime() - Date.parse(this.lastFailure.at) < REST_MS
    );
  }

  private chosen(): SpeakerChoice {
    try {
      return speakerChoiceSchema.parse(JSON.parse(this.memory.get(KEY) ?? ''));
    } catch {
      return { speaker: null };
    }
  }

  private failed(speaker: Speaker, error: unknown): void {
    // Sentences that waited for the same start fail together; one report is enough.
    if (this.resting()) return;
    const reason = error instanceof Error ? error.message : String(error);
    this.lastFailure = { speaker: speaker.name, reason, at: this.clock().toISOString() };
    this.log.error(`${reason}. The browser's voice reads for the next 5 minutes.`);
  }
}
