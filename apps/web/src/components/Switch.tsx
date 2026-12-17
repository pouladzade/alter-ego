import type { JSX } from 'react';

export function Switch(props: {
  on: boolean;
  label: string;
  busy?: boolean;
  onToggle: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      disabled={props.busy}
      onClick={props.onToggle}
    >
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
      <strong className="switch-value">{props.on ? 'On' : 'Off'}</strong>
    </button>
  );
}
