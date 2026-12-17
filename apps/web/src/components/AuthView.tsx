import { useCallback, useState } from 'react';
import type { AuthStatus } from '@alter-ego/shared';
import { stopRunner } from '../api/agent';
import { setup, signIn, signOut } from '../api/auth';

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

  const heading = status.configured ? 'Sign in' : 'First-launch setup';

  return (
    <section className="panel auth-panel">
      <h1 className="screen-title">{heading}</h1>
      <p className="screen-lede">
        {status.configured
          ? 'Enter your owner passphrase to unlock the local dashboard.'
          : 'Choose a passphrase (at least 8 characters). It protects this local installation; it is hashed and never shown again.'}
      </p>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field">
          <label htmlFor="owner-passphrase">Owner passphrase</label>
          <input
            id="owner-passphrase"
            type="password"
            autoComplete={status.configured ? 'current-password' : 'new-password'}
            value={passphrase}
            minLength={status.configured ? 1 : 8}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </div>
        <button type="submit" className="btn primary" disabled={busy || passphrase.length === 0}>
          {busy ? 'Signing in…' : status.configured ? 'Sign in' : 'Create passphrase'}
        </button>
      </form>
      {error && (
        <div className="error-block" role="alert">
          <h3>{status.configured ? 'Sign in failed' : 'Setup failed'}</h3>
          <p>{error}</p>
        </div>
      )}
      {status.configured && (
        <div className="auth-stop">
          <button type="button" className="btn" onClick={() => void stop()}>
            Stop the agent
          </button>
          <p role="status">{stopNote || 'Stop works without signing in.'}</p>
        </div>
      )}
    </section>
  );
}

export async function performSignOut(onDone: () => void): Promise<void> {
  try {
    await signOut();
  } finally {
    onDone();
  }
}
