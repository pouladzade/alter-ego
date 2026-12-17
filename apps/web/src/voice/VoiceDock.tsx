import { useEffect, useRef, useState } from 'react';
import { fetchRunner, stopRunner, updateAgentSettings } from '../api/agent';
import { Icon } from '../components/Icon';
import { HeardCard } from './HeardCard';
import { useSpokenReplies } from './useSpokenReplies';
import type { SpokenReplies } from './useSpokenReplies';
import { useVoiceInput } from './useVoiceInput';
import { interpretTranscript } from './voiceCommands';
import type { VoiceCommand } from './voiceCommands';

interface VoiceDockProps {
  /** Sending is unavailable (nothing selected, or a send is already running). */
  disabled?: boolean;
  /** Sends text through the surface's normal path; resolves to the reply to read aloud, if any. */
  onSend: (text: string) => Promise<string>;
  /** Puts text into the surface's message box for the owner to edit. */
  onEdit: (text: string) => void;
  /** Shared spoken-reply state, when the surface also reads replies to typed messages. */
  spoken?: SpokenReplies;
  /** Only the microphone and hands-free, and nothing while voice is not set up. */
  compact?: boolean;
  /**
   * How often the key to talk was pressed (the small window on the desktop). Each press starts
   * to listen or ends the sentence, and what was heard is sent after the same 3 seconds as in hands-free.
   */
  presses?: number;
}

/**
 * Voice controls shared by the chat surfaces: a push-to-talk microphone, the
 * "I heard" check before anything is sent, a fixed set of spoken commands that
 * skip the model, optional spoken replies, and a hands-free mode. Hands-free
 * is refused while the agent is working on tasks.
 */
export function VoiceDock({
  disabled = false,
  onSend,
  onEdit,
  spoken: shared,
  compact = false,
  presses,
}: VoiceDockProps) {
  const [heard, setHeard] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [busy, setBusy] = useState(false);
  const handsFreeRef = useRef(false);
  handsFreeRef.current = handsFree;
  const ownSpoken = useSpokenReplies();
  const spoken = shared ?? ownSpoken;
  const voiceRef = useRef<ReturnType<typeof useVoiceInput> | null>(null);

  async function runCommand(command: VoiceCommand) {
    try {
      if (command === 'stop') {
        setHandsFree(false);
        voiceRef.current?.cancel();
        spoken.cancel();
        await stopRunner();
        setNote('Stopped the agent.');
      } else if (command === 'pause-autopilot') {
        await updateAgentSettings({ paused: true });
        setNote('Autopilot is paused.');
      } else {
        spoken.setEnabled(false);
        setNote('Spoken replies are off.');
      }
    } catch (err) {
      setNote(`The command did not work: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const voice = useVoiceInput(
    (text) => {
      const command = interpretTranscript(text);
      if (command) {
        void runCommand(command);
        return;
      }
      setNote(null);
      setHeard(text);
    },
    () => {
      if (handsFreeRef.current) {
        setHandsFree(false);
        setNote('Nothing was heard, so hands-free is off.');
      }
    },
  );
  voiceRef.current = voice;

  const listen = (): void => {
    // It would hear itself.
    spoken.cancel();
    spoken.prepare();
    void voice.start();
  };

  const pressed = useRef(0);
  useEffect(() => {
    if (presses === undefined || presses === pressed.current || !voice.available) return;
    pressed.current = presses;
    if (voice.phase === 'recording') {
      voice.stop();
    } else if (voice.phase === 'idle' && !busy) {
      setHeard(null);
      listen();
    }
  });

  /** Hands-free listens only while the agent is not working on tasks. */
  async function listenIfAllowed(): Promise<void> {
    try {
      const runner = await fetchRunner();
      if (runner.state !== 'idle') {
        setHandsFree(false);
        setNote('The agent is working, so hands-free is off. Use the microphone button.');
        return;
      }
    } catch {
      setHandsFree(false);
      setNote('The agent state could not be read, so hands-free is off.');
      return;
    }
    spoken.prepare();
    void voice.start();
  }

  async function send(text: string) {
    setHeard(null);
    setBusy(true);
    try {
      const reply = await onSend(text);
      await spoken.speak(reply);
    } catch {
      setHandsFree(false);
    } finally {
      setBusy(false);
    }
    if (handsFreeRef.current) await listenIfAllowed();
  }

  const recording = voice.phase === 'recording';

  if (compact && !voice.available) return null;

  return (
    <div className="voice-dock">
      <div className="row-actions">
        <button
          type="button"
          className={`btn icon-btn${recording ? ' danger' : ''}`}
          disabled={!voice.available || voice.phase === 'transcribing' || disabled || busy}
          aria-pressed={recording}
          aria-label={recording ? 'Stop recording' : 'Speak a message'}
          title={voice.available ? 'Speak a message' : (voice.reason ?? 'Voice input is off')}
          onClick={() => {
            if (recording) {
              voice.stop();
            } else {
              listen();
            }
          }}
        >
          <Icon name={recording ? 'stop' : 'mic'} size="sm" />
        </button>
        {presses === undefined && (
          <button
            type="button"
            className="btn"
            aria-pressed={handsFree}
            disabled={!voice.available || disabled || busy}
            title="Keep listening after each reply. You see what was heard for 3 seconds before it is sent."
            onClick={() => {
              if (handsFree) {
                setHandsFree(false);
                voice.cancel();
                spoken.cancel();
              } else {
                setHandsFree(true);
                setHeard(null);
                void listenIfAllowed();
              }
            }}
          >
            {handsFree ? 'Stop hands-free' : 'Hands-free'}
          </button>
        )}
        {!compact && spoken.supported && (
          <label className="muted-note">
            <input
              type="checkbox"
              checked={spoken.enabled}
              onChange={(e) => spoken.setEnabled(e.target.checked)}
            />{' '}
            Read replies aloud
          </label>
        )}
        {!compact && spoken.supported && (
          <button
            type="button"
            className="btn"
            onClick={() => void spoken.say('This is how replies will sound.')}
          >
            Test voice
          </button>
        )}
      </div>

      {recording && (
        <p className="notice" role="status">
          Listening. It stops when you stop talking, or press the button. Audio stays on this
          computer.
        </p>
      )}
      {voice.phase === 'transcribing' && (
        <p className="notice" role="status">
          Turning your speech into text. Check it before it is sent.
        </p>
      )}
      {heard !== null && (
        <HeardCard
          text={heard}
          autoSendSeconds={handsFree || presses !== undefined ? 3 : null}
          onSend={() => void send(heard)}
          onEdit={() => {
            onEdit(heard);
            setHeard(null);
            setHandsFree(false);
          }}
          onDiscard={() => {
            setHeard(null);
            setHandsFree(false);
          }}
        />
      )}
      {note && (
        <p className="notice" role="status">
          {note}
        </p>
      )}
      {spoken.error && (
        <div className="error-block" role="alert">
          <h3>Replies cannot be read aloud.</h3>
          <p>{spoken.error}</p>
        </div>
      )}
      {voice.error && (
        <div className="error-block" role="alert">
          <h3>Voice input did not work.</h3>
          <p>{voice.error}</p>
        </div>
      )}
      {!voice.available && voice.reason && (
        <p className="muted-note">Voice input is off: {voice.reason}</p>
      )}
    </div>
  );
}
