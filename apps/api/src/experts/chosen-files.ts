import { basename } from 'node:path';
import type { VaultRepository } from '@alter-ego/storage';
import type { LoadedExpert } from './expert-loader';

/** One file setting of a task, and the document the owner chose for it; null when there is none. */
export interface ChosenFile {
  label: string;
  file: { name: string; contentHash: string } | null;
}

type Vault = Pick<VaultRepository, 'getVaultFileById' | 'getVaultFileDetail'>;

/** The newest version of a document that still exists, or null. */
export function documentOf(id: unknown, vault: Vault): ChosenFile['file'] {
  const found = typeof id === 'string' && id !== '' ? vault.getVaultFileById(id) : null;
  const latest =
    found && found.deletedAt === null ? vault.getVaultFileDetail(found.id)?.versions.at(-1) : null;
  return found && latest
    ? { name: basename(found.relativePath), contentHash: latest.contentHash }
    : null;
}

/** The files a task may give away, as chosen in the settings of its expert. */
export function chosenFiles(
  expert: LoadedExpert,
  taskId: string,
  settings: Record<string, unknown>,
  vault: Vault,
): ChosenFile[] {
  const task = expert.manifest.tasks.find((t) => t.id === taskId);
  return (task?.uploads ?? []).map((upload) => {
    const name = upload.slice('settings.'.length);
    return {
      label: expert.settings?.properties?.[name]?.title ?? name,
      file: documentOf(settings[name], vault),
    };
  });
}
