import { useId, type JSX } from 'react';

/** What the engines that listen and the voices that speak have in common for this list. */
interface Option {
  id: string;
  name: string;
  about: string;
  available: boolean;
  reason: string | null;
}

/** One choice between programs; those that are not set up say what is missing. */
export function EngineOptions(props: {
  legend: string;
  engines: readonly Option[];
  active: string | null;
  disabled: boolean;
  onChoose: (id: string) => void;
}): JSX.Element {
  const { legend, engines, active, disabled, onChoose } = props;
  const group = useId();
  return (
    <fieldset className="speech-engines" disabled={disabled}>
      <legend>{legend}</legend>
      {engines.map((engine) => (
        <label key={engine.id} className="speech-engine">
          <input
            type="radio"
            name={group}
            checked={engine.id === active}
            disabled={!engine.available}
            onChange={() => onChoose(engine.id)}
          />
          <span>
            <strong>{engine.name}</strong>
            <span className="muted">
              {engine.available ? engine.about : `Not set up: ${engine.reason ?? ''}.`}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
