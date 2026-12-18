import type {
  SecretEntry,
  SecretInput,
  SecretUpdate,
  SecretValue,
  SecretsSetupResult,
  SecretsStatus,
  SecretsUnlockInput,
  SecretsView,
} from '@alter-ego/shared';
import { deleteJson, getJson, postJson, putJson } from './client';

const one = (id: string): string => `/api/secrets/${encodeURIComponent(id)}`;

export function fetchSecrets(): Promise<SecretsView> {
  return getJson<SecretsView>('/api/secrets');
}

export function setUpSecrets(passphrase: string): Promise<SecretsSetupResult> {
  return postJson<SecretsSetupResult>('/api/secrets/setup', { passphrase });
}

export function unlockSecrets(input: SecretsUnlockInput): Promise<SecretsStatus> {
  return postJson<SecretsStatus>('/api/secrets/unlock', input);
}

export function lockSecrets(): Promise<SecretsStatus> {
  return postJson<SecretsStatus>('/api/secrets/lock', {});
}

export function createSecret(input: SecretInput): Promise<SecretEntry> {
  return postJson<SecretEntry>('/api/secrets', input);
}

export function updateSecret(id: string, input: SecretUpdate): Promise<SecretEntry> {
  return putJson<SecretEntry>(one(id), input);
}

export function deleteSecret(id: string): Promise<unknown> {
  return deleteJson<unknown>(one(id));
}

export function revealSecret(id: string): Promise<SecretValue> {
  return postJson<SecretValue>(`${one(id)}/reveal`, {});
}
