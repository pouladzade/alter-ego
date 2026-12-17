import { useEffect, useState, type JSX } from 'react';
import { Conversation } from '../components/Conversation';
import { useCore } from '../core/CoreContext';
import { desktop } from '../core/desktop';
import { LivingCore } from '../core/LivingCore';
import { stopReading } from './readAloud';
import { SoundButton } from './SoundButton';
import { soundOnUnlessChosen } from './soundSetting';

/**
 * The small window that a key opens from any program: press and speak, and the answer is
 * shown and read aloud. It is the same conversation as on Home.
 */
export function TalkWindow(): JSX.Element {
  const { events, snapshot } = useCore();
  const [presses, setPresses] = useState(0);
  // Closing ends a recording: the conversation starts anew.
  const [visit, setVisit] = useState(0);

  useEffect(() => {
    soundOnUnlessChosen();
    return desktop?.on('talk', () => setPresses((n) => n + 1));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const close = (): void => {
    stopReading();
    setPresses(0);
    setVisit((n) => n + 1);
    desktop?.closeTalk();
  };

  return (
    <div className="talk-window">
      <header className="talk-window-head" data-mood={snapshot.mood}>
        <LivingCore mood={snapshot.mood} size="small" />
        <strong role="status">{snapshot.label}</strong>
        <SoundButton />
        <button type="button" className="btn quiet" onClick={close}>
          Close
        </button>
      </header>
      <Conversation key={visit} events={events} presses={presses} />
    </div>
  );
}
