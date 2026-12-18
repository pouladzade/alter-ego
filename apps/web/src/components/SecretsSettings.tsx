import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { SecretEntry, SecretValue, SecretsView } from '@alter-ego/shared';
import {
  createSecret,
  deleteSecret,
  fetchSecrets,
  lockSecrets,
  revealSecret,
  setUpSecrets,
  unlockSecrets,
  updateSecret,
} from '../api/secrets';
import { Icon } from './Icon';
import {
  SHOW_FOR_MS,
  codeGroups,
  filterEntries,
  isLockedError,
  plainError,
  siteLabel,
} from './secretsText';

/**
 * Settings panel for passwords and secrets: the only things the app encrypts.
 * Names and sites are readable; values are opened one at a time, on request,
 * and hide themselves again after a short while.
 */
export function SecretsSettings() {
  const [view, setView] = useState<SecretsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setView(await fetchSecrets());
      setError(null);
    } catch (err) {
      setError(plainError(err, 'Your passwords could not be loaded. Try again.'));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const status = view?.status;
  const open = status?.open === true;

  async function onLock() {
    try {
      await lockSecrets();
      await refresh();
    } catch (err) {
      setError(plainError(err, 'The vault could not be locked. Try again.'));
    }
  }

  return (
    <section className="panel secrets" aria-labelledby="secrets-title">
      <div className="panel-heading">
        <h2 id="secrets-title">Passwords and secrets</h2>
        {status?.setUp && !recoveryCode && (
          <div className="secrets-state">
            <span className={open ? 'chip success' : 'chip neutral'}>
              <Icon name="lock" size="sm" />
              {open ? 'Open' : 'Locked'}
            </span>
            {open && (
              <button type="button" className="btn quiet" onClick={() => void onLock()}>
                Lock
              </button>
            )}
          </div>
        )}
      </div>
      <p className="muted-note">
        Encrypted on this computer. Only you can open them; your clone cannot see them.
      </p>

      {error && (
        <p className="error-block" role="alert">
          {error}
        </p>
      )}

      {!view && !error && <p className="notice">Loading…</p>}

      {view && recoveryCode && (
        <RecoveryCode code={recoveryCode} onDone={() => setRecoveryCode(null)} />
      )}

      {view && !recoveryCode && !view.status.setUp && (
        <SetUp
          onDone={async (code) => {
            setRecoveryCode(code);
            await refresh();
          }}
        />
      )}

      {view && !recoveryCode && view.status.setUp && !open && (
        <Unlock entries={view.entries} onOpened={refresh} />
      )}

      {view && !recoveryCode && open && (
        <OpenVault entries={view.entries} onChanged={refresh} onLocked={refresh} />
      )}
    </section>
  );
}

/* --------------------------------- set up --------------------------------- */

function SetUp({ onDone }: { onDone: (code: string) => Promise<void> }) {
  const id = useId();
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await setUpSecrets(passphrase);
      setPassphrase('');
      await onDone(result.recoveryCode);
    } catch (err) {
      setError(plainError(err, 'The vault could not be set up. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="secrets-form" onSubmit={(event) => void onSubmit(event)}>
      <p>
        Set the vault up once. It opens with your sign-in passphrase, and a recovery code opens it
        if you ever forget that.
      </p>
      <div className="field">
        <label htmlFor={id}>Your sign-in passphrase</label>
        <input
          id={id}
          type="password"
          autoComplete="current-password"
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          required
        />
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button type="submit" className="btn primary" disabled={busy || passphrase === ''}>
          {busy ? 'Setting up…' : 'Set up the vault'}
        </button>
      </div>
    </form>
  );
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [written, setWritten] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className="recovery">
      <h3 ref={headingRef} tabIndex={-1}>
        Write this recovery code on paper
      </h3>
      <p className="recovery-code" aria-label={`Recovery code: ${codeGroups(code).join(' ')}`}>
        {codeGroups(code).map((group, index) => (
          <span key={index}>{group}</span>
        ))}
      </p>
      <p>
        It is shown only now. It opens your passwords if you forget your passphrase.{' '}
        <strong>If you lose both, your passwords are lost.</strong> Keep the paper somewhere safe,
        not on this computer.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={written}
          onChange={(event) => setWritten(event.target.checked)}
        />
        I wrote it down
      </label>
      <div className="row-actions">
        <button type="button" className="btn primary" disabled={!written} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/* --------------------------------- locked --------------------------------- */

function Unlock({
  entries,
  onOpened,
}: {
  entries: readonly SecretEntry[];
  onOpened: () => Promise<void>;
}) {
  const id = useId();
  const [useCode, setUseCode] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await unlockSecrets(useCode ? { recoveryCode: value } : { passphrase: value });
      setValue('');
      setError(null);
      await onOpened();
    } catch (err) {
      setError(plainError(err, 'The vault could not be opened. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="secrets-form" onSubmit={(event) => void onSubmit(event)}>
        <div className="field">
          <label htmlFor={id}>{useCode ? 'Recovery code' : 'Your sign-in passphrase'}</label>
          <input
            id={id}
            type={useCode ? 'text' : 'password'}
            autoComplete={useCode ? 'off' : 'current-password'}
            spellCheck={false}
            className={useCode ? 'mono' : undefined}
            placeholder={useCode ? 'XXXX-XXXX-…' : undefined}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
          />
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="row-actions">
          <button type="submit" className="btn primary" disabled={busy || value === ''}>
            {busy ? 'Opening…' : 'Open'}
          </button>
          <button
            type="button"
            className="btn quiet"
            onClick={() => {
              setUseCode(!useCode);
              setValue('');
              setError(null);
            }}
          >
            {useCode ? 'Use my passphrase' : 'Use the recovery code'}
          </button>
        </div>
      </form>
      {entries.length > 0 && (
        <ul className="secret-list" aria-label="Saved passwords and secrets">
          {entries.map((entry) => (
            <li key={entry.id} className="secret-row">
              <EntryName entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------------------------------- open ---------------------------------- */

type Editing = { kind: 'new' } | { kind: 'edit'; entry: SecretEntry; value: SecretValue } | null;

function OpenVault({
  entries,
  onChanged,
  onLocked,
}: {
  entries: readonly SecretEntry[];
  onChanged: () => Promise<void>;
  onLocked: () => Promise<void>;
}) {
  const filterId = useId();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = filterEntries(entries, query);

  /** Every action ends here: a locked vault reloads the panel into its locked state. */
  async function fail(err: unknown, fallback: string) {
    if (isLockedError(err)) {
      await onLocked();
      return;
    }
    setError(plainError(err, fallback));
  }

  async function startEdit(entry: SecretEntry) {
    try {
      setEditing({ kind: 'edit', entry, value: await revealSecret(entry.id) });
      setError(null);
    } catch (err) {
      await fail(err, 'This entry could not be opened. Try again.');
    }
  }

  return (
    <>
      <div className="secrets-toolbar">
        {entries.length > 5 && (
          <div className="field">
            <label htmlFor={filterId} className="sr-only">
              Find a password
            </label>
            <input
              id={filterId}
              type="search"
              placeholder="Find by name or website"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        )}
        {editing === null && (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setEditing({ kind: 'new' });
              setError(null);
            }}
          >
            Add a password or secret
          </button>
        )}
      </div>

      {error && (
        <p className="error-block" role="alert">
          {error}
        </p>
      )}

      {editing !== null && (
        <EntryForm
          editing={editing}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
          onFail={fail}
        />
      )}

      {entries.length === 0 && editing === null && (
        <p className="notice">Nothing saved yet. Add a password, a PIN or a card number.</p>
      )}
      {entries.length > 0 && shown.length === 0 && (
        <p className="notice">Nothing matches “{query}”.</p>
      )}

      {shown.length > 0 && (
        <ul className="secret-list" aria-label="Saved passwords and secrets">
          {shown.map((entry) => (
            <SecretRow
              key={entry.id}
              entry={entry}
              editingThis={editing?.kind === 'edit' && editing.entry.id === entry.id}
              onEdit={() => void startEdit(entry)}
              onDeleted={onChanged}
              onFail={fail}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function EntryName({ entry }: { entry: SecretEntry }) {
  const site = siteLabel(entry.site);
  return (
    <div className="secret-name">
      <span className="row-title">{entry.name}</span>
      {site && <span className="row-sub">{site}</span>}
    </div>
  );
}

function SecretRow({
  entry,
  editingThis,
  onEdit,
  onDeleted,
  onFail,
}: {
  entry: SecretEntry;
  editingThis: boolean;
  onEdit: () => void;
  onDeleted: () => Promise<void>;
  onFail: (err: unknown, fallback: string) => Promise<void>;
}) {
  const [value, setValue] = useState<SecretValue | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // A shown value hides itself again, and never outlives the row.
  useEffect(() => {
    if (value === null) return undefined;
    const timer = setTimeout(() => setValue(null), SHOW_FOR_MS);
    return () => clearTimeout(timer);
  }, [value]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function onShow() {
    if (value) {
      setValue(null);
      return;
    }
    try {
      setValue(await revealSecret(entry.id));
    } catch (err) {
      await onFail(err, 'This entry could not be opened. Try again.');
    }
  }

  async function onCopy() {
    try {
      const opened = value ?? (await revealSecret(entry.id));
      await navigator.clipboard.writeText(opened.secret);
      setCopied(true);
    } catch (err) {
      await onFail(err, 'It could not be copied. Use Show and copy it by hand.');
    }
  }

  async function onDelete() {
    try {
      await deleteSecret(entry.id);
      await onDeleted();
    } catch (err) {
      setConfirming(false);
      await onFail(err, 'It could not be deleted. Try again.');
    }
  }

  return (
    <li className="secret-row" data-editing={editingThis || undefined}>
      <EntryName entry={entry} />
      {confirming ? (
        <div className="secret-confirm" role="group" aria-label={`Delete ${entry.name}`}>
          <span>Delete {entry.name}? It cannot be brought back.</span>
          <button type="button" className="btn danger" onClick={() => void onDelete()}>
            Delete
          </button>
          <button type="button" className="btn quiet" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </div>
      ) : (
        <div className="secret-actions">
          <button
            type="button"
            className="btn quiet"
            aria-expanded={value !== null}
            onClick={() => void onShow()}
          >
            {value ? 'Hide' : 'Show'}
          </button>
          <button type="button" className="btn quiet" onClick={() => void onCopy()}>
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button type="button" className="btn quiet" onClick={onEdit} disabled={editingThis}>
            Edit
          </button>
          <button
            type="button"
            className="btn quiet"
            aria-label={`Delete ${entry.name}`}
            onClick={() => setConfirming(true)}
          >
            Delete
          </button>
        </div>
      )}
      {value && (
        <dl className="secret-value">
          {value.username && (
            <>
              <dt>Username</dt>
              <dd className="mono">{value.username}</dd>
            </>
          )}
          <dt>Password or secret</dt>
          <dd className="mono">{value.secret}</dd>
          {value.note && (
            <>
              <dt>Note</dt>
              <dd>{value.note}</dd>
            </>
          )}
        </dl>
      )}
    </li>
  );
}

function EntryForm({
  editing,
  onCancel,
  onSaved,
  onFail,
}: {
  editing: Exclude<Editing, null>;
  onCancel: () => void;
  onSaved: () => Promise<void>;
  onFail: (err: unknown, fallback: string) => Promise<void>;
}) {
  const base = useId();
  const existing = editing.kind === 'edit' ? editing : null;
  const [name, setName] = useState(existing?.entry.name ?? '');
  const [site, setSite] = useState(existing?.entry.site ?? '');
  const [username, setUsername] = useState(existing?.value.username ?? '');
  const [secret, setSecret] = useState('');
  const [note, setNote] = useState(existing?.value.note ?? '');
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const fields = { name, site, username, note };
      if (existing) {
        await updateSecret(existing.entry.id, secret === '' ? fields : { ...fields, secret });
      } else {
        await createSecret({ ...fields, secret });
      }
      setSecret('');
      await onSaved();
    } catch (err) {
      await onFail(err, 'It could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="secret-form"
      aria-label={existing ? `Edit ${existing.entry.name}` : 'Add a password or secret'}
      onSubmit={(event) => void onSubmit(event)}
    >
      <div className="field">
        <label htmlFor={`${base}-name`}>Name</label>
        <input
          ref={firstRef}
          id={`${base}-name`}
          type="text"
          autoComplete="off"
          placeholder="Bank login, Wi-Fi, passport number"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={120}
        />
      </div>
      <div className="field">
        <label htmlFor={`${base}-site`}>
          Website <span className="optional">optional</span>
        </label>
        <input
          id={`${base}-site`}
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="bank.example"
          value={site}
          onChange={(event) => setSite(event.target.value)}
          maxLength={300}
        />
      </div>
      <div className="field">
        <label htmlFor={`${base}-user`}>
          Username <span className="optional">optional</span>
        </label>
        <input
          id={`${base}-user`}
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          maxLength={300}
        />
      </div>
      <div className="field">
        <label htmlFor={`${base}-secret`}>Password or secret</label>
        <div className="secret-input">
          <input
            id={`${base}-secret`}
            type={showSecret ? 'text' : 'password'}
            autoComplete="new-password"
            spellCheck={false}
            className="mono"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            required={!existing}
            maxLength={4000}
            aria-describedby={existing ? `${base}-keep` : undefined}
          />
          <button
            type="button"
            className="btn quiet"
            aria-pressed={showSecret}
            onClick={() => setShowSecret(!showSecret)}
          >
            {showSecret ? 'Hide' : 'Show'}
          </button>
        </div>
        {existing && (
          <span id={`${base}-keep`} className="hint">
            Leave empty to keep the current one.
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${base}-note`}>
          Note <span className="optional">optional</span>
        </label>
        <textarea
          id={`${base}-note`}
          rows={2}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={2000}
        />
      </div>
      <div className="row-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? 'Saving…' : existing ? 'Save changes' : 'Save'}
        </button>
        <button type="button" className="btn quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
