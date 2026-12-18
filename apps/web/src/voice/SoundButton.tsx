import type { JSX } from 'react';
import { useCore } from '../core/CoreContext';
import { Icon } from '../components/Icon';
import { useVoiceGettingReady } from './readAloud';
import { useSpokenReplies } from './useSpokenReplies';

/** Sound on or off, in the header of every page. Off ends at once what is being read. */
export function SoundButton(): JSX.Element | null {
  const spoken = useSpokenReplies();
  const { readingError } = useCore();
  const error = spoken.error ?? (spoken.enabled ? readingError : null);
  const gettingReady = useVoiceGettingReady();
  if (!spoken.supported) return null;
  const toggle = (): void => {
    const on = !spoken.enabled;
    spoken.setEnabled(on);
    // Proves that it works, or says why it does not.
    if (on) void spoken.say('Sound is on.');
  };
  return (
    <>
      <button
        type="button"
        className="sound-button"
        aria-pressed={spoken.enabled}
        data-tip={
          spoken.enabled
            ? 'Replies and reports are read aloud. Turn it off to stop at once.'
            : 'Read replies and reports aloud.'
        }
        onClick={toggle}
      >
        <Icon name={spoken.enabled ? 'sound-on' : 'sound-off'} />
        <span aria-live="polite">
          {gettingReady ? 'Voice gets ready…' : spoken.enabled ? 'Sound on' : 'Sound off'}
        </span>
      </button>
      {error && (
        <p className="sound-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
