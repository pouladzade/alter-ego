import { useEffect, useRef, useState } from 'react';

interface HeardCardProps {
  text: string;
  /** Seconds before the text is sent by itself (hands-free); null waits for the owner. */
  autoSendSeconds: number | null;
  onSend: () => void;
  onEdit: () => void;
  onDiscard: () => void;
}

/** Shows what the microphone understood so the owner can check it before it is sent. */
export function HeardCard({ text, autoSendSeconds, onSend, onEdit, onDiscard }: HeardCardProps) {
  const [left, setLeft] = useState(autoSendSeconds);
  const sendRef = useRef(onSend);
  sendRef.current = onSend;

  useEffect(() => {
    if (left === null || autoSendSeconds === null) return undefined;
    if (left <= 0) {
      sendRef.current();
      return undefined;
    }
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, autoSendSeconds]);

  return (
    <div className="panel heard-card" role="status">
      <p>
        I heard: <q>{text}</q>
      </p>
      {autoSendSeconds !== null && left !== null && left > 0 && (
        <p className="muted-note">Sending in {left} seconds. Choose Edit or Discard to stop it.</p>
      )}
      <div className="row-actions">
        <button type="button" className="btn primary" onClick={onSend}>
          Send
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setLeft(null);
            onEdit();
          }}
        >
          Edit
        </button>
        <button
          type="button"
          className="btn quiet"
          onClick={() => {
            setLeft(null);
            onDiscard();
          }}
        >
          Discard
        </button>
      </div>
    </div>
  );
}
