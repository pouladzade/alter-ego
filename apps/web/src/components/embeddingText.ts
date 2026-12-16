import type { EmbeddingStatus } from '@alter-ego/shared';

export function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`;
}

/** One plain sentence describing what search can do right now. */
export function searchSummary(status: EmbeddingStatus): string {
  switch (status.state) {
    case 'ready':
      if (status.passages === 0) return 'Search by meaning is ready. Add documents to use it.';
      if (status.embedded < status.passages) {
        return `Indexing ${status.embedded} of ${status.passages} passages. Keyword search works meanwhile.`;
      }
      return 'Search by meaning is on, in English and German.';
    case 'downloading': {
      const d = status.download;
      return d
        ? `Downloading the model: ${formatMegabytes(d.receivedBytes)} of ${formatMegabytes(d.totalBytes)}.`
        : 'Downloading the model.';
    }
    case 'error':
      return status.reason ?? 'Search by meaning stopped working. Keyword search still works.';
    default:
      return 'Only keyword search is on. Download the model to find passages by meaning, including across English and German.';
  }
}

/** The status needs refreshing while something is happening in the background. */
export function isBusy(status: EmbeddingStatus | null): boolean {
  if (status === null) return false;
  if (status.state === 'downloading') return true;
  return status.state === 'ready' && (status.indexing || status.embedded < status.passages);
}
