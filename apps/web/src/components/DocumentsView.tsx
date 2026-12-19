import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DocumentEnding,
  DocumentRecord,
  DocumentSummary,
  DocumentTypesResponse,
  SearchHit,
} from '@alter-ego/shared';
import {
  deleteDocument,
  documentsEnding,
  listDocumentRecords,
  listDocumentTypes,
  listDocuments,
  saveDocumentRecord,
  uploadDocument,
} from '../api/documents';
import { searchDocuments } from '../api/search';
import { EndsSoon, RecordForm, WhatIsMissing } from './DocumentRecords';
import { draftFor, draftToInput, recordLine } from './documentRecordForm';

export function DocumentsView() {
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [fileName, setFileName] = useState('');
  const [catalog, setCatalog] = useState<DocumentTypesResponse>({ types: [], sets: [] });
  const [records, setRecords] = useState<DocumentRecord[]>([]);
  const [ending, setEnding] = useState<DocumentEnding[]>([]);
  const [describing, setDescribing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);

  const typeById = useMemo(
    () => new Map(catalog.types.map((type) => [type.id, type])),
    [catalog.types],
  );
  const recordOf = useMemo(
    () => new Map(records.map((record) => [record.documentId, record])),
    [records],
  );

  const refresh = useCallback(async () => {
    try {
      const [nextDocs, nextRecords, nextEnding] = await Promise.all([
        listDocuments(),
        listDocumentRecords(),
        documentsEnding(90),
      ]);
      setDocs(nextDocs);
      setRecords(nextRecords);
      setEnding(nextEnding.records);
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

  useEffect(() => {
    listDocumentTypes()
      .then(setCatalog)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  function nameOf(documentId: string): string {
    return docs.find((doc) => doc.id === documentId)?.relativePath ?? '';
  }

  async function onSaved(doc: DocumentSummary) {
    setDescribing(null);
    setNotice(`Saved what ${doc.relativePath} is.`);
    await refresh();
  }

  /** A proposal of the clone becomes the owner's own record, unchanged. */
  async function onConfirm(doc: DocumentSummary, record: DocumentRecord) {
    const type = typeById.get(record.docType);
    if (!type) return;
    try {
      await saveDocumentRecord(doc.id, draftToInput(draftFor(record, catalog.types), type));
      setNotice(`Confirmed what ${doc.relativePath} is.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setFileName(file.name);
    setUploadFailed(false);
    try {
      await uploadDocument(file);
      await refresh();
    } catch (err) {
      setUploadFailed(true);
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
      <EndsSoon records={ending} typeById={typeById} nameOf={nameOf} />
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="error-block" role="alert">
          {uploadFailed && <h3>Extraction failed. Original file remains available.</h3>}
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

      <WhatIsMissing sets={catalog.sets} />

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
          {docs.map((doc) => {
            const record = recordOf.get(doc.id) ?? null;
            const open = describing === doc.id;
            return (
              <li key={doc.id} className="list-row doc-row">
                <span className="row-title">{doc.relativePath}</span>
                {record && (
                  <span className="doc-record">
                    {recordLine(record, typeById.get(record.docType))}
                  </span>
                )}
                <span className="row-sub">
                  v{doc.versionNo} · {doc.pageCount} page(s) · {doc.passageCount} passage(s)
                </span>
                {record?.review === 'proposed' && !open && (
                  <span className="doc-proposed">
                    <span className="chip warning">Proposed by your clone</span>
                  </span>
                )}
                <div className="row-actions">
                  {record?.review === 'proposed' && !open && (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void onConfirm(doc, record)}
                    >
                      Confirm
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    aria-expanded={open}
                    disabled={catalog.types.length === 0}
                    onClick={() => {
                      setNotice(null);
                      setDescribing(open ? null : doc.id);
                    }}
                  >
                    {record ? 'Edit' : 'Describe'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void onDelete(doc.vaultFileId)}
                  >
                    Delete
                  </button>
                </div>
                {open && (
                  <RecordForm
                    doc={doc}
                    record={record}
                    types={catalog.types}
                    onSaved={() => void onSaved(doc)}
                    onCancel={() => setDescribing(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
