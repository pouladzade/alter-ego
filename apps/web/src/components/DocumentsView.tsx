import { useCallback, useEffect, useState } from 'react';
import type { DocumentSummary, SearchHit } from '@alter-ego/shared';
import { deleteDocument, listDocuments, uploadDocument } from '../api/documents';
import { searchDocuments } from '../api/search';

export function DocumentsView() {
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [fileName, setFileName] = useState('');

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setFileName(file.name);
    try {
      await uploadDocument(file);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    try {
      setHits(await searchDocuments(query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDelete(vaultFileId: string) {
    try {
      await deleteDocument(vaultFileId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="view">
      {error && (
        <div className="error-block" role="alert">
          <h3>Extraction failed. Original file remains available.</h3>
          <p>{error}</p>
        </div>
      )}

      <section className="panel">
        <div className="panel-heading">
          <h2>Add document</h2>
        </div>
        <label className="field">
          <span>Upload document (txt, md, pdf)</span>
          <input type="file" accept=".txt,.md,.markdown,.pdf" onChange={(e) => void onUpload(e)} />
        </label>
        {busy && (
          <p className="notice">
            {fileName === '' ? 'Extracting text…' : `Extracting text from ${fileName}.`}
          </p>
        )}
      </section>

      <form className="inline-form" onSubmit={(e) => void onSearch(e)}>
        <input
          type="search"
          placeholder="Search passages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search passages"
        />
        <button type="submit" className="btn">
          Search
        </button>
      </form>

      {hits.length > 0 && (
        <section className="panel">
          <div className="panel-heading">
            <h2>Search results</h2>
          </div>
          <ul className="list">
            {hits.map((hit) => (
              <li key={hit.passageId} className="list-row">
                <span className="row-sub">
                  {hit.relativePath} v{hit.versionNo} p{hit.pageNo}
                </span>
                <span>{hit.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!loaded ? (
        <p className="notice">Loading documents.</p>
      ) : docs.length === 0 ? (
        <p className="empty">No documents in vault.</p>
      ) : (
        <ul className="list">
          {docs.map((doc) => (
            <li key={doc.id} className="list-row">
              <span className="row-title">{doc.relativePath}</span>
              <span className="row-sub">
                v{doc.versionNo} · {doc.pageCount} page(s) · {doc.passageCount} passage(s)
              </span>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => void onDelete(doc.vaultFileId)}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
