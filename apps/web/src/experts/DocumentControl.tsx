import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { VaultFileDetail } from '@alter-ego/shared';
import { listFiles, uploadDocument } from '../api/documents';
import { errorText } from './useLoad';

/** Chooses one of the owner's documents, or adds a new one. The value is the id of the document. */
export function DocumentControl(props: {
  id: string;
  value: string;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  onChange: (id: string) => void;
}): JSX.Element {
  const { id, value, onChange } = props;
  const [files, setFiles] = useState<VaultFileDetail[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const load = useCallback(async (): Promise<void> => {
    try {
      setFiles((await listFiles()).filter((file) => file.deletedAt === null));
      setProblem(null);
    } catch (error) {
      setProblem(`Your documents could not be loaded. ${errorText(error)}`);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const add = async (file: File): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const added = await uploadDocument(file);
      await load();
      onChange(added.vaultFileId);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  const gone = files !== null && value !== '' && !files.some((file) => file.id === value);
  return (
    <>
      <span className="xp-document">
        <select
          id={id}
          value={value}
          disabled={files === null || busy}
          aria-describedby={props.describedBy}
          aria-invalid={props.invalid}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{files === null ? 'Loading' : 'Not chosen'}</option>
          {gone ? <option value={value}>This document was deleted</option> : null}
          {(files ?? []).map((file) => (
            <option key={file.id} value={file.id}>
              {file.relativePath}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {busy ? 'Adding' : 'Add a file'}
        </button>
        <input
          ref={picker}
          type="file"
          accept=".pdf,.txt,.md"
          hidden
          aria-label="Add a file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void add(file);
          }}
        />
      </span>
      {problem ? (
        <p className="xp-error" role="alert">
          {problem}
        </p>
      ) : null}
    </>
  );
}
