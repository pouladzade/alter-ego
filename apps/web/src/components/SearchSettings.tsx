import { useCallback, useEffect, useState } from 'react';
import type { EmbeddingStatus } from '@alter-ego/shared';
import { downloadEmbeddingModel, fetchEmbeddingStatus, rebuildEmbeddings } from '../api/embeddings';
import { formatMegabytes, isBusy, searchSummary } from './embeddingText';

/** Settings panel for search by meaning: model state, download and rebuild. */
export function SearchSettings() {
  const [status, setStatus] = useState<EmbeddingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchEmbeddingStatus());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const busy = isBusy(status);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => void refresh(), 1500);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  async function act(run: () => Promise<EmbeddingStatus>) {
    try {
      setStatus(await run());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Search by meaning</h2>
      </div>
      {error && (
        <div className="error-block" role="alert">
          <h3>Search status could not be read.</h3>
          <p>{error}</p>
        </div>
      )}
      {status ? (
        <>
          <p>{searchSummary(status)}</p>
          {status.state === 'downloading' && status.download && (
            <progress
              value={status.download.receivedBytes}
              max={status.download.totalBytes}
              aria-label="Model download progress"
            />
          )}
          <p className="muted-note">
            Model: {status.model.name}, {formatMegabytes(status.model.sizeBytes)}. It runs on this
            computer; your documents are never sent anywhere.
          </p>
          <div className="row-actions">
            {(status.state === 'missing' || status.state === 'error') && (
              <button
                type="button"
                className="btn primary"
                onClick={() => void act(downloadEmbeddingModel)}
              >
                Download model ({formatMegabytes(status.model.sizeBytes)})
              </button>
            )}
            {status.state === 'ready' && (
              <button type="button" className="btn" onClick={() => void act(rebuildEmbeddings)}>
                Rebuild index
              </button>
            )}
          </div>
        </>
      ) : (
        !error && <p className="notice">Loading search status…</p>
      )}
    </section>
  );
}
