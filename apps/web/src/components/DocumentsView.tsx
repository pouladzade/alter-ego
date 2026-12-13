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

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocuments());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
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
    <section>
      {error && <p className="error">{error}</p>}

      <label className="upload">
        Upload document (txt, md, pdf)
        <input type="file" accept=".txt,.md,.markdown,.pdf" onChange={(e) => void onUpload(e)} />
        {busy && <span className="muted"> uploading…</span>}
      </label>

      <form onSubmit={(e) => void onSearch(e)} className="search-form">
        <input
          placeholder="search passages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit">Search</button>
      </form>

      {hits.length > 0 && (
        <ul className="hit-list">
          {hits.map((hit) => (
            <li key={hit.passageId}>
              <span className="citation">
                {hit.relativePath} v{hit.versionNo} p{hit.pageNo}
              </span>
              <p>{hit.text}</p>
            </li>
          ))}
        </ul>
      )}

      <ul className="doc-list">
        {docs.map((doc) => (
          <li key={doc.id}>
            <span>
              <strong>{doc.relativePath}</strong> (v{doc.versionNo}, {doc.pageCount} page(s),{' '}
              {doc.passageCount} passage(s))
            </span>
            <button type="button" onClick={() => void onDelete(doc.vaultFileId)}>
              delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
