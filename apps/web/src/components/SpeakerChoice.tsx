import { useEffect, useRef, useState, type JSX } from 'react';
import {
  BROWSER_SPEAKER,
  DEFAULT_SPEAKING_SPEED,
  MAX_SPEAKING_SPEED,
  MIN_SPEAKING_SPEED,
} from '@alter-ego/shared';
import type { SpeakingSettings } from '@alter-ego/shared';
import { chooseSpeaker, fetchSpeaking, setSpeakingSpeed } from '../api/voice';
import { errorText, useLoad } from '../experts/useLoad';
import { usableSpeed, useVoiceGettingReady } from '../voice/readAloud';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { clockTime } from './cortexState';
import { EngineOptions } from './EngineOptions';

const SAMPLES = [
  ['English', 'Hello. This is how I will read my replies to you.'],
  ['German', 'Hallo. So werde ich dir meine Antworten vorlesen.'],
] as const;

/** The switch between the voices that read replies aloud, with a sample in each language. */
export function SpeakerChoice(): JSX.Element | null {
  const { result, set, reload } = useLoad(fetchSpeaking, 'speaking');
  const spoken = useSpokenReplies();
  const gettingReady = useVoiceGettingReady();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (result.state === 'loading') return null;
  if (result.state === 'error') {
    return (
      <p className="error" role="alert">
        The voices could not be loaded. {result.message}
      </p>
    );
  }
  const { speakers, active, lastFailure } = result.data;
  const choose = (speaker: string): void => {
    setSaving(true);
    spoken.cancel();
    chooseSpeaker({ speaker })
      .then(
        (next) => {
          set(next);
          setProblem(null);
        },
        (error: unknown) => setProblem(errorText(error)),
      )
      .finally(() => setSaving(false));
  };
  return (
    <>
      <EngineOptions
        legend="Who speaks"
        engines={speakers}
        active={active}
        disabled={saving}
        onChoose={choose}
      />
      <SpeedControl speed={usableSpeed(result.data.speed)} onSaved={set} />
      <div className="row-actions voice-samples">
        {SAMPLES.map(([language, text]) => (
          <button
            key={language}
            type="button"
            className="btn"
            disabled={saving}
            // A failure during the sample shows below.
            onClick={() => void spoken.say(text).then(reload)}
          >
            Hear it in {language}
          </button>
        ))}
        {gettingReady ? <span role="status">The voice gets ready…</span> : null}
      </div>
      {active === BROWSER_SPEAKER ? null : (
        <p className="muted">
          It runs on this computer. Ten minutes after the last reply it leaves the graphics card. If
          it fails, the browser&apos;s voice goes on.
        </p>
      )}
      {lastFailure ? (
        <p className="notice" role="status">
          {lastFailure.speaker} failed at {clockTime(lastFailure.at)}, so the browser&apos;s voice
          reads for five minutes. {lastFailure.reason}.
        </p>
      ) : null}
      {problem === null ? null : (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {spoken.error === null ? null : (
        <p className="error" role="alert">
          Replies cannot be read aloud. {spoken.error}
        </p>
      )}
    </>
  );
}

/** How the speed reads beside the slider. */
export function speedWords(speed: number): string {
  const times = `${Number(speed.toFixed(2))}×`;
  if (speed === DEFAULT_SPEAKING_SPEED) return `${times}, the voice's own pace`;
  return speed < DEFAULT_SPEAKING_SPEED ? `${times}, slower` : `${times}, faster`;
}

/** Waits this long after the slider stops before saving. */
const SAVE_AFTER_MS = 400;

/** How fast every voice reads. Saved a moment after the slider stops; the samples play it. */
function SpeedControl(props: {
  speed: number;
  onSaved: (next: SpeakingSettings) => void;
}): JSX.Element {
  const [speed, setSpeed] = useState(props.speed);
  const [problem, setProblem] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const change = (next: number): void => {
    setSpeed(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setSpeakingSpeed({ speed: next }).then(
        (saved) => {
          setProblem(null);
          props.onSaved(saved);
        },
        (error: unknown) => setProblem(errorText(error)),
      );
    }, SAVE_AFTER_MS);
  };

  return (
    <div className="voice-speed">
      <label htmlFor="voice-speed">Speed</label>
      <div className="voice-speed-row">
        <span aria-hidden="true">Slower</span>
        <input
          id="voice-speed"
          type="range"
          min={MIN_SPEAKING_SPEED}
          max={MAX_SPEAKING_SPEED}
          step={0.05}
          value={speed}
          aria-valuetext={speedWords(speed)}
          aria-describedby="voice-speed-now"
          onChange={(event) => change(Number(event.target.value))}
        />
        <span aria-hidden="true">Faster</span>
      </div>
      <p id="voice-speed-now" className="muted">
        {speedWords(speed)}. Every voice reads at this speed, without a higher pitch.{' '}
        {speed !== DEFAULT_SPEAKING_SPEED && (
          <button
            type="button"
            className="btn quiet"
            onClick={() => change(DEFAULT_SPEAKING_SPEED)}
          >
            Back to normal
          </button>
        )}
      </p>
      {problem === null ? null : (
        <p className="error" role="alert">
          The speed could not be saved. {problem}
        </p>
      )}
    </div>
  );
}
