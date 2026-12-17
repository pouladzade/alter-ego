import { useState, type JSX, type ReactNode } from 'react';
import type { ExpertField } from '@alter-ego/shared';
import { controlFor, labelOf, toDraft, type Draft, type DraftObject } from './fields';
import { Icon } from '../components/Icon';
import { DocumentControl } from './DocumentControl';

/**
 * One component per kind of control. `FieldControl` picks it from the field's
 * type and `view`; nothing here knows an expert.
 */

export const UNSUPPORTED_TEXT = 'This field is not supported by this version of the app.';

export interface FieldControlProps {
  /** Unique within the page, for labels. */
  id: string;
  name: string;
  field: ExpertField;
  draft: Draft | undefined;
  onChange: (draft: Draft) => void;
  required?: boolean;
  /** Messages by field path (`answers.0.answer`) or by top level name. */
  errors: Record<string, string>;
  path?: string;
  depth?: number;
}

export function FieldControl(props: FieldControlProps): JSX.Element {
  const { id, name, field, draft, onChange, errors, depth = 0 } = props;
  const path = props.path ?? name;
  const kind = controlFor(field, depth);
  const label = labelOf(name, field);
  const message = errors[path];
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [field.description ? hintId : '', message ? errorId : ''].filter(Boolean).join(' ') ||
    undefined;
  const optional = props.required ? null : <span className="xp-optional"> optional</span>;
  const hint = field.description ? (
    <p className="hint" id={hintId}>
      {field.description}
    </p>
  ) : null;
  const error = message ? (
    <p className="xp-error" id={errorId} role="alert">
      {message}
    </p>
  ) : null;
  const text = typeof draft === 'string' ? draft : '';
  const invalid = message ? true : undefined;

  const shell = (control: ReactNode): JSX.Element => (
    <div className="field xp-field">
      <label htmlFor={id}>
        {label}
        {optional}
      </label>
      {hint}
      {control}
      {error}
    </div>
  );

  switch (kind) {
    case 'text':
    case 'email':
    case 'link':
      return shell(
        <input
          id={id}
          type={kind === 'text' ? 'text' : kind === 'link' ? 'url' : 'email'}
          value={text}
          maxLength={field.maxLength}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          autoComplete="off"
          onChange={(e) => onChange(e.target.value)}
        />,
      );
    case 'long_text':
      return shell(
        <textarea
          id={id}
          rows={5}
          value={text}
          maxLength={field.maxLength}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
        />,
      );
    case 'document':
      return shell(
        <DocumentControl
          id={id}
          value={text}
          describedBy={describedBy}
          invalid={invalid}
          onChange={onChange}
        />,
      );
    case 'number':
      return shell(
        <input
          id={id}
          className="xp-short"
          type="number"
          inputMode="decimal"
          step={field.type === 'integer' ? 1 : 'any'}
          min={field.minimum}
          max={field.maximum}
          value={text}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
        />,
      );
    case 'money':
      return shell(
        <span className="xp-unit">
          <input
            id={id}
            className="xp-short"
            type="text"
            inputMode="decimal"
            value={text}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
          />
          {field.currency ? <span aria-hidden="true">{field.currency}</span> : null}
        </span>,
      );
    case 'date':
      return shell(
        <input
          id={id}
          className="xp-short"
          type="date"
          value={text}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
        />,
      );
    case 'choice':
      return shell(
        <select
          id={id}
          value={text}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          onChange={(e) => onChange(e.target.value)}
        >
          {props.required && text !== '' ? null : <option value="">Not chosen</option>}
          {(field.enum ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>,
      );
    case 'toggle':
      return (
        <div className="field xp-field xp-toggle">
          <label className="xp-check" htmlFor={id}>
            <input
              id={id}
              type="checkbox"
              checked={draft === true}
              aria-describedby={describedBy}
              onChange={(e) => onChange(e.target.checked)}
            />
            <span>{label}</span>
          </label>
          {hint}
          {error}
        </div>
      );
    case 'list': {
      const items = Array.isArray(draft)
        ? draft.filter((v): v is string => typeof v === 'string')
        : [];
      return (
        <fieldset className="field xp-field xp-set" aria-describedby={describedBy}>
          <legend>
            {label}
            {optional}
          </legend>
          {hint}
          <ListControl id={id} label={label} items={items} onChange={(next) => onChange(next)} />
          {error}
        </fieldset>
      );
    }
    case 'table':
    case 'cards': {
      const rows = Array.isArray(draft) ? draft : [];
      return (
        <fieldset className="field xp-field xp-set" aria-describedby={describedBy}>
          <legend>
            {label}
            {optional}
          </legend>
          {hint}
          <RowsControl {...props} path={path} rows={rows} depth={depth} />
          {error}
        </fieldset>
      );
    }
    case 'group': {
      const values: DraftObject = typeof draft === 'object' && !Array.isArray(draft) ? draft : {};
      return (
        <fieldset className="field xp-field xp-set" aria-describedby={describedBy}>
          <legend>{label}</legend>
          {hint}
          <FieldList
            idPrefix={id}
            schema={field}
            values={values}
            onChange={onChange}
            errors={errors}
            path={path}
            depth={depth + 1}
          />
        </fieldset>
      );
    }
    default:
      return (
        <div className="field xp-field">
          <span className="xp-label">{label}</span>
          <p className="notice">{UNSUPPORTED_TEXT}</p>
        </div>
      );
  }
}

/** The fields of an object schema, in the order the schema lists them. */
export function FieldList(props: {
  idPrefix: string;
  schema: ExpertField;
  values: DraftObject;
  onChange: (values: DraftObject) => void;
  errors: Record<string, string>;
  path?: string;
  depth?: number;
}): JSX.Element {
  const { idPrefix, schema, values, onChange, errors, path, depth = 0 } = props;
  const required = new Set(schema.required ?? []);
  return (
    <>
      {Object.entries(schema.properties ?? {}).map(([name, child]) => (
        <FieldControl
          key={name}
          id={`${idPrefix}-${name}`}
          name={name}
          field={child}
          draft={values[name]}
          required={required.has(name)}
          errors={errors}
          path={path ? `${path}.${name}` : name}
          depth={depth}
          onChange={(next) => onChange({ ...values, [name]: next })}
        />
      ))}
    </>
  );
}

/** A list of short texts: tokens that can be removed, and one box to add. */
export function ListControl(props: {
  id: string;
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
}): JSX.Element {
  const { id, label, items, onChange } = props;
  const [text, setText] = useState('');
  const add = (): void => {
    const value = text.trim();
    if (value === '' || items.includes(value)) {
      setText('');
      return;
    }
    onChange([...items, value]);
    setText('');
  };
  return (
    <div className="xp-list">
      {items.length > 0 ? (
        <ul className="xp-tokens" aria-label={label}>
          {items.map((item, index) => (
            <li key={`${item}-${index}`} className="xp-token">
              <span>{item}</span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                <Icon name="close" size="sm" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="xp-add">
        <input
          id={id}
          type="text"
          value={text}
          aria-label={`Add to ${label}`}
          placeholder="Add one"
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn" onClick={add} disabled={text.trim() === ''}>
          Add
        </button>
      </div>
    </div>
  );
}

/** A list of small forms, one per row, for an array of objects. */
function RowsControl(props: FieldControlProps & { rows: Draft[]; path: string }): JSX.Element {
  const { id, field, rows, onChange, errors, path } = props;
  const item = field.items;
  const depth = (props.depth ?? 0) + 1;
  if (!item) return <p className="notice">{UNSUPPORTED_TEXT}</p>;
  const blank = toDraft(item, undefined, depth);
  const limit = field.maxItems ?? 50;
  return (
    <div className="xp-rows">
      {rows.map((row, index) => (
        <div className="xp-row" key={index}>
          <div className="xp-row-fields">
            <FieldList
              idPrefix={`${id}-${index}`}
              schema={item}
              values={typeof row === 'object' && !Array.isArray(row) ? row : {}}
              errors={errors}
              path={`${path}.${index}`}
              depth={depth}
              onChange={(next) => onChange(rows.map((r, i) => (i === index ? next : r)))}
            />
          </div>
          <button
            type="button"
            className="btn quiet"
            aria-label={`Remove ${labelOf(props.name, field)} row ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Icon name="close" size="sm" />
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn"
        disabled={rows.length >= limit}
        onClick={() => onChange([...rows, blank])}
      >
        <Icon name="add" size="sm" />
        Add
      </button>
    </div>
  );
}
