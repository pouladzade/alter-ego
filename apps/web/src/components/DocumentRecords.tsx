import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  DocumentEnding,
  DocumentRecord,
  DocumentSet,
  DocumentSetMissingResponse,
  DocumentSummary,
  DocumentType,
} from '@alter-ego/shared';
import { documentSetMissing, saveDocumentRecord } from '../api/documents';
import {
  GROUP_LABELS,
  asksEndDate,
  changeType,
  defaultYear,
  draftFor,
  draftToInput,
  endsLabel,
  periodInput,
  typesByGroup,
} from './documentRecordForm';
import type { RecordDraft } from './documentRecordForm';

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Records that end within 90 days or have ended, nearest first. Shown only when there are any. */
export function EndsSoon({
  records,
  typeById,
  nameOf,
}: {
  records: DocumentEnding[];
  typeById: Map<string, DocumentType>;
  nameOf: (documentId: string) => string;
}) {
  if (records.length === 0) return null;
  return (
    <section className="panel doc-ending" aria-labelledby="doc-ending-title">
      <div className="panel-heading">
        <h2 id="doc-ending-title">Ends soon</h2>
      </div>
      <ul className="doc-ending-list">
        {records.map((record) => (
          <li key={record.id}>
            <span className="row-title">
              {record.title ?? typeById.get(record.docType)?.name ?? record.docType}
            </span>
            <span className="row-sub">{nameOf(record.documentId)}</span>
            <span className={record.daysUntil < 0 ? 'chip danger' : 'chip warning'}>
              {endsLabel(record.daysUntil)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Choose a set and a year; each slot shows have / need. Worked out by the server on request. */
export function WhatIsMissing({ sets }: { sets: DocumentSet[] }) {
  const setFieldId = useId();
  const yearFieldId = useId();
  // The sets arrive after the first render, so an empty choice means the first set.
  const [chosen, setSetId] = useState('');
  const setId = chosen || (sets[0]?.id ?? '');
  const [year, setYear] = useState(() => defaultYear(new Date()));
  const [result, setResult] = useState<DocumentSetMissingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = sets.find((s) => s.id === setId);
  const needsYear = set?.for === 'year';
  const ready = set !== undefined && (!needsYear || /^\d{4}$/.test(year));

  useEffect(() => {
    if (!ready) return;
    let live = true;
    documentSetMissing(setId, needsYear ? year : null)
      .then((answer) => {
        if (!live) return;
        setResult(answer);
        setError(null);
      })
      .catch((err: unknown) => {
        if (live) setError(message(err));
      });
    return () => {
      live = false;
    };
  }, [setId, year, needsYear, ready]);

  if (sets.length === 0) return null;
  const shown = ready ? result : null;
  return (
    <section className="panel" aria-labelledby="doc-missing-title">
      <div className="panel-heading">
        <h2 id="doc-missing-title">What is missing</h2>
      </div>
      <div className="doc-missing-controls">
        <div className="field">
          <label htmlFor={setFieldId}>For</label>
          <select id={setFieldId} value={setId} onChange={(e) => setSetId(e.target.value)}>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {needsYear && (
          <div className="field doc-year">
            <label htmlFor={yearFieldId}>Year</label>
            <input
              id={yearFieldId}
              type="text"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={year}
              onChange={(e) => setYear(e.target.value.trim())}
            />
          </div>
        )}
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {shown && shown.set.id === setId && (
        <ul className="doc-slots" aria-live="polite">
          {shown.slots.map((slot) => (
            <li key={slot.label}>
              <span>{slot.label}</span>
              <span className="doc-count">
                {slot.have} / {slot.need}
              </span>
              {slot.missing > 0 ? (
                <span className="chip warning">missing {slot.missing}</span>
              ) : (
                <span className="chip success">{slot.need === 0 ? 'optional' : 'complete'}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted-note">Only records you confirmed count.</p>
    </section>
  );
}

/** The Describe form: what the document is, its dates and the fields its type asks for. */
export function RecordForm({
  doc,
  record,
  types,
  onSaved,
  onCancel,
}: {
  doc: DocumentSummary;
  record: DocumentRecord | null;
  types: DocumentType[];
  onSaved: (record: DocumentRecord) => void;
  onCancel: () => void;
}) {
  const base = useId();
  const [draft, setDraft] = useState<RecordDraft>(() => draftFor(record, types));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const type = types.find((t) => t.id === draft.docType);
  const period = periodInput(type);

  function set<K extends keyof RecordDraft>(key: K, value: RecordDraft[K]): void {
    setDraft((now) => ({ ...now, [key]: value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!type) return;
    setBusy(true);
    try {
      onSaved(await saveDocumentRecord(doc.id, draftToInput(draft, type)));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const id = (name: string): string => `${base}-${name}`;
  return (
    <form
      className="doc-form"
      onSubmit={(e) => void onSubmit(e)}
      aria-label={`Describe ${doc.relativePath}`}
    >
      <div className="field">
        <label htmlFor={id('type')}>Type</label>
        <select
          id={id('type')}
          value={draft.docType}
          onChange={(e) => {
            const next = types.find((t) => t.id === e.target.value);
            if (next) setDraft((now) => changeType(now, next));
          }}
        >
          {typesByGroup(types).map((group) => (
            <optgroup key={group.group} label={group.label}>
              {group.types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={id('group')}>Group</label>
        <select
          id={id('group')}
          value={draft.groupName}
          onChange={(e) => set('groupName', e.target.value as RecordDraft['groupName'])}
        >
          {Object.entries(GROUP_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="field doc-wide">
        <label htmlFor={id('title')}>
          Title<span className="optional">optional</span>
        </label>
        <input
          id={id('title')}
          type="text"
          value={draft.title}
          maxLength={300}
          onChange={(e) => set('title', e.target.value)}
        />
      </div>
      <div className="field doc-wide">
        <label htmlFor={id('issuer')}>
          Issued by<span className="optional">optional</span>
        </label>
        <input
          id={id('issuer')}
          type="text"
          value={draft.issuer}
          maxLength={300}
          onChange={(e) => set('issuer', e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={id('issued')}>
          Issued on<span className="optional">optional</span>
        </label>
        <input
          id={id('issued')}
          type="date"
          value={draft.issued}
          onChange={(e) => set('issued', e.target.value)}
        />
      </div>
      {asksEndDate(type) && (
        <div className="field">
          <label htmlFor={id('valid')}>Valid until</label>
          <input
            id={id('valid')}
            type="date"
            value={draft.validUntil}
            onChange={(e) => set('validUntil', e.target.value)}
          />
        </div>
      )}
      {period && (
        <div className="field">
          <label htmlFor={id('period')}>{period.label}</label>
          <input
            id={id('period')}
            type="text"
            inputMode="numeric"
            placeholder={period.placeholder}
            pattern={period.pattern}
            aria-describedby={id('period-hint')}
            value={draft.period}
            onChange={(e) => set('period', e.target.value)}
          />
          <span id={id('period-hint')} className="hint">
            {period.hint}
          </span>
        </div>
      )}
      {type?.fields.map((field) => (
        <div className="field" key={field.name}>
          <label htmlFor={id(`f-${field.name}`)}>
            {field.label}
            <span className="optional">
              {field.class === 'never_model' ? 'never shown to your clone' : 'optional'}
            </span>
          </label>
          <input
            id={id(`f-${field.name}`)}
            type={field.kind === 'date' ? 'date' : 'text'}
            inputMode={field.kind === 'number' ? 'decimal' : undefined}
            autoComplete="off"
            value={draft.fields[field.name] ?? ''}
            onChange={(e) =>
              setDraft((now) => ({
                ...now,
                fields: { ...now.fields, [field.name]: e.target.value },
              }))
            }
          />
        </div>
      ))}
      {error && (
        <p className="field-error doc-wide" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions doc-wide">
        <button type="submit" className="btn primary" disabled={busy || !type}>
          Save
        </button>
        <button type="button" className="btn quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
