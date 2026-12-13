import { useCallback, useState } from 'react';
import type { AuthStatus } from '@alter-ego/shared';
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

  const heading = status.configured ? 'Sign in' : 'First-launch setup';

  return (
    <div className="auth-panel">
      <h2>{heading}</h2>
      <p className="muted">
        {status.configured
          ? 'Enter your owner passphrase to unlock the local dashboard.'
          : 'Choose a passphrase (at least 8 characters). It protects this local installation; it is hashed and never shown again.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          type="password"
          autoComplete={status.configured ? 'current-password' : 'new-password'}
          placeholder="Owner passphrase"
          value={passphrase}
          minLength={status.configured ? 1 : 8}
          onChange={(event) => setPassphrase(event.target.value)}
        />
        <button type="submit" disabled={busy || passphrase.length === 0}>
          {busy ? 'Working…' : status.configured ? 'Sign in' : 'Create passphrase'}
        </button>
      </form>
      {error && <p className="error">Sign-in failed: {error}</p>}
    </div>
  );
}

export async function performSignOut(onDone: () => void): Promise<void> {
  try {
    await signOut();
  } finally {
    onDone();
  }
}
