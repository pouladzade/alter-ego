import { useCallback, useState } from 'react';
import type { AuthStatus } from '@alter-ego/shared';
import { stopRunner } from '../api/agent';
import { setup, signIn, signOut } from '../api/auth';
import { desktop } from '../core/desktop';
import { LivingCore } from '../core/LivingCore';
import { Wordmark } from './Brand';
import { Icon } from './Icon';

export interface AuthViewProps {
  status: AuthStatus;
  onAuthenticated: () => void;
}

/**
 * First-launch setup, sign-in, and sign-out. On a fresh installation the owner
 * chooses a passphrase (the onboarding secret) before anything else is
 * reachable; afterwards the same passphrase signs back in. Credentials are sent
 * only to the loopback API and never persisted by this UI.
 */
export function AuthView({ status, onAuthenticated }: AuthViewProps) {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopNote, setStopNote] = useState('');

  const submit = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      if (status.configured) {
        await signIn(passphrase);
      } else {
        await setup(passphrase);
      }
      setPassphrase('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [passphrase, status.configured, onAuthenticated]);

  const stop = useCallback(async () => {
    setStopNote('Stopping…');
    try {
      const { state } = await stopRunner();
      setStopNote(state === 'idle' ? 'The agent is not running.' : 'The agent is stopping.');
    } catch (err) {
      setStopNote(`Stop failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const isNew = !status.configured;
  const action = isNew ? 'Create passphrase' : 'Sign in';

  return (
    <main className="gate">
      <LivingCore mood={busy ? 'thinking' : 'ready'} size="large" className="gate-core" />
      <h1 className="gate-name">
        <span className="sr-only">alter-ego, {action}</span>
        <Wordmark className="gate-mark" />
      </h1>
      <p className="gate-lede" id="gate-lede">
        {isNew
          ? 'Choose a passphrase of at least 8 characters. Only a scrambled form is stored, so keep it safe.'
          : 'Enter your passphrase to wake your clone.'}
        {desktop ? ' You stay signed in here until you sign out.' : ''}
      </p>
      <form
        className="gate-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="sr-only" htmlFor="owner-passphrase">
          Passphrase
        </label>
        <input
          id="owner-passphrase"
          type="password"
          autoFocus
          placeholder="Passphrase"
          aria-describedby="gate-lede"
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={passphrase}
          minLength={isNew ? 8 : 1}
          onChange={(event) => setPassphrase(event.target.value)}
        />
        <button type="submit" className="btn primary" disabled={busy || passphrase.length === 0}>
          {busy ? 'One moment...' : action}
        </button>
      </form>
      {error && (
        <p className="gate-problem" role="alert">
          {error}
        </p>
      )}
      {!isNew && (
        <div className="gate-stop">
          <button type="button" className="btn quiet" onClick={() => void stop()}>
            <Icon name="stop" size="sm" /> Stop the agent
          </button>
          <span role="status">{stopNote}</span>
        </div>
      )}
    </main>
  );
}

export async function performSignOut(onDone: () => void): Promise<void> {
  try {
    await signOut();
  } finally {
    onDone();
  }
}
