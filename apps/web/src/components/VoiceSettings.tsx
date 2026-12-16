import { useEffect, useState } from 'react';
import type { VoiceStatus } from '@alter-ego/shared';
import { fetchVoiceStatus } from '../api/voice';

/** Settings panel for voice input: whether local transcription is set up. */
export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    void fetchVoiceStatus()
      .then(setStatus)
      .catch(() => setError(true));
  }, []);

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Voice input</h2>
      </div>
      {error && <p className="notice">Voice status could not be read.</p>}
      {status?.available && (
        <p>
          Voice input is on. Use the microphone button in Chat. Speech is turned into text on this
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
    </section>
  );
}
