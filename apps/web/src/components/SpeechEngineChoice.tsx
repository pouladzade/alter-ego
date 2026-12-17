import { useState, type JSX } from 'react';
import type { SpeechChoice, SpeechLanguage } from '@alter-ego/shared';
import { chooseSpeech, fetchSpeechSettings } from '../api/voice';
import { errorText, useLoad } from '../experts/useLoad';
import { clockTime } from './cortexState';
import { EngineOptions } from './EngineOptions';

const LANGUAGES: [SpeechLanguage, string][] = [
  ['auto', 'Recognize it'],
  ['en', 'English'],
  ['de', 'German'],
];

/** The switch between the local engines that turn speech into text. */
export function SpeechEngineChoice(): JSX.Element | null {
  const { result, set } = useLoad(fetchSpeechSettings, 'speech');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (result.state === 'loading') return null;
  if (result.state === 'error') {
    return (
      <p className="error" role="alert">
        The speech engines could not be loaded. {result.message}
      </p>
    );
  }
  const { engines, chosen, active, lastFailure } = result.data;
  const save = (choice: SpeechChoice): void => {
    setSaving(true);
    chooseSpeech(choice)
      .then(
        (next) => {
          set(next);
          setProblem(null);
        },
        (error: unknown) => setProblem(errorText(error)),
      )
      .finally(() => setSaving(false));
  };
  const current = engines.find((e) => e.id === active);
  return (
    <>
      <EngineOptions
        legend="Who listens"
        engines={engines}
        active={active}
        disabled={saving}
        onChoose={(engine) => save({ ...chosen, engine })}
      />
      {current?.takesLanguage ? (
        <div className="field">
          <label htmlFor="speech-language">Language you speak</label>
          <select
            id="speech-language"
            value={chosen.language}
            disabled={saving}
            onChange={(e) => save({ ...chosen, language: e.target.value as SpeechLanguage })}
          >
            {LANGUAGES.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <p className="muted">
        Both run on this computer. The choice holds from the next sentence. If one fails, the other
        takes the sentence.
      </p>
      {lastFailure ? (
        <p className="notice" role="status">
          {lastFailure.engine} failed at {clockTime(lastFailure.at)}.{' '}
          {lastFailure.insteadUsed
            ? `${lastFailure.insteadUsed} took the sentence.`
            : 'No other engine could take the sentence.'}
        </p>
      ) : null}
      {problem === null ? null : (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
