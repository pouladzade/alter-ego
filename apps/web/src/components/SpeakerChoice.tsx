import { useState, type JSX } from 'react';
import { BROWSER_SPEAKER } from '@alter-ego/shared';
import { chooseSpeaker, fetchSpeaking } from '../api/voice';
import { errorText, useLoad } from '../experts/useLoad';
import { useVoiceGettingReady } from '../voice/readAloud';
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
