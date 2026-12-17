import { Suspense, lazy, useState, type JSX } from 'react';
import type { ExpertTextFile } from '@alter-ego/shared';
import { Icon } from '../components/Icon';
import { Loading } from './ExpertTabs';
import { newPath, problemsIn, purposeOf } from './expertFile';

/** Loaded only when a file is opened. */
const CodeEditor = lazy(() => import('./CodeEditor'));

/** The files of an expert on the left, the open one in an editor on the right. */
export function FileBrowser(props: {
  files: ExpertTextFile[];
  problems: string[];
  /** Changes when the texts come from somewhere else than this editor. */
  version: number;
  onChange?: (files: ExpertTextFile[]) => void;
}): JSX.Element {
  const { files, problems, onChange } = props;
  const [wanted, setWanted] = useState('manifest.json');
  const open = files.find((f) => f.path === wanted) ?? files[0];
  if (!open) return <p className="empty">There are no files in it.</p>;
  const needed = open.path === 'manifest.json' || open.path === 'content/instructions.md';

  return (
    <div className="xp-files">
      <nav className="xp-filelist" aria-label="Files of this expert">
        <ul>
          {files.map((file) => (
            <li key={file.path}>
              <button
                type="button"
                aria-current={file.path === open.path ? 'true' : undefined}
                onClick={() => setWanted(file.path)}
              >
                <span>{file.path.replace(/^content\//, '')}</span>
                {problemsIn(file.path, problems) ? (
                  <Icon name="warning" size="sm" label="Has a problem" />
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        {onChange ? (
          <AddFile
            files={files}
            onAdd={(path) => {
              onChange([...files, { path, text: path.endsWith('.json') ? '{\n}\n' : '' }]);
              setWanted(path);
            }}
          />
        ) : null}
      </nav>
      <div className="xp-fileopen">
        <p className="xp-filehead">
          <strong>{open.path}</strong>
          <span className="muted">{purposeOf(open.path, files)}</span>
          {onChange && !needed ? (
            <button
              type="button"
              className="btn small"
              onClick={() => onChange(files.filter((f) => f.path !== open.path))}
            >
              Delete file
            </button>
          ) : null}
        </p>
        <Suspense fallback={<Loading what="the editor" />}>
          <CodeEditor
            key={`${open.path}#${props.version}`}
            path={open.path}
            text={open.text}
            readOnly={!onChange}
            onChange={(text) =>
              onChange?.(files.map((f) => (f.path === open.path ? { path: f.path, text } : f)))
            }
          />
        </Suspense>
      </div>
    </div>
  );
}

function AddFile(props: { files: ExpertTextFile[]; onAdd: (path: string) => void }): JSX.Element {
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (typed === null) {
    return (
      <button type="button" className="btn small" onClick={() => setTyped('')}>
        <Icon name="add" size="sm" />
        Add file
      </button>
    );
  }
  const close = (): void => {
    setTyped(null);
    setError(null);
  };
  return (
    <form
      className="xp-addfile"
      onSubmit={(e) => {
        e.preventDefault();
        const result = newPath(typed, props.files);
        if ('error' in result) {
          setError(result.error);
        } else {
          props.onAdd(result.path);
          close();
        }
      }}
    >
      <label htmlFor="xp-newfile">Name of the new file</label>
      <input
        id="xp-newfile"
        type="text"
        autoFocus
        autoComplete="off"
        placeholder="tasks/write.input.schema.json"
        value={typed}
        aria-invalid={error ? true : undefined}
        onChange={(e) => setTyped(e.target.value)}
      />
      {error ? (
        <p className="xp-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="xp-actions">
        <button type="submit" className="btn small primary">
          Add
        </button>
        <button type="button" className="btn small" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** What is wrong, in a list. */
export function Problems(props: { problems: string[] }): JSX.Element | null {
  return props.problems.length === 0 ? null : (
    <div className="xp-problems" role="alert">
      <strong>
        <Icon name="warning" size="sm" />
        {props.problems.length === 1
          ? 'One thing is wrong'
          : `${props.problems.length} things are wrong`}
      </strong>
      <ul>
        {props.problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  );
}
