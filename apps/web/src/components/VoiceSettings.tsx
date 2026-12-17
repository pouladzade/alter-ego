import { useEffect, useState } from 'react';
import type { VoiceStatus } from '@alter-ego/shared';
import { fetchVoiceStatus } from '../api/voice';
import { useSpokenReplies } from '../voice/useSpokenReplies';
import { SpeechEngineChoice } from './SpeechEngineChoice';

/** Settings panel for voice input: whether local transcription is set up. */
export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [error, setError] = useState(false);
  const spoken = useSpokenReplies();

  useEffect(() => {
    void fetchVoiceStatus()
      .then(setStatus)
      .catch(() => setError(true));
  }, []);

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Voice</h2>
      </div>
      {error && <p className="notice">Voice status could not be read.</p>}
      {status?.available && (
        <p>
          Voice input is on. Use the microphone button on Home. Speech is turned into text on this
          computer, you review it before sending, and the audio is not kept.
        </p>
      )}
      {status && !status.available && (
        <p>
          Voice input is off: {status.reason ?? 'local transcription is not set up'}. See the
          operations guide for installing the local speech engine.
        </p>
      )}
      {!status && !error && <p className="notice">Checking voice input…</p>}
      <SpeechEngineChoice />
      {spoken.supported && (
        <div className="row-actions">
          <label>
            <input
              type="checkbox"
              checked={spoken.enabled}
              onChange={(e) => spoken.setEnabled(e.target.checked)}
            />{' '}
            Read replies aloud
          </label>
          <button type="button" className="btn" onClick={() => void spoken.test()}>
            Test voice
          </button>
        </div>
      )}
      {spoken.error && (
        <p className="notice" role="alert">
          Replies cannot be read aloud: {spoken.error}
        </p>
      )}
    </section>
  );
}
