import { useEffect, useState, type JSX } from 'react';
import type { ExpertCheck, ExpertFiles, ExpertPage, ExpertTextFile } from '@alter-ego/shared';
import {
  checkExpertFile,
  copyExpert,
  expertFileUrl,
  fetchExpertFiles,
  goBackExpert,
  removeExpert,
  saveExpertFiles,
} from '../api/experts';
import { Icon } from '../components/Icon';
import { useCore } from '../core/CoreContext';
import { Failure, Loading } from './ExpertTabs';
import { FileBrowser, Problems } from './FileBrowser';
import { sameFiles } from './expertFile';
import { expertHash } from './route';
import { errorText, useLoad } from './useLoad';

/** Changes that are not saved yet, by expert, so opening another page does not lose them. */
const drafts = new Map<string, ExpertTextFile[]>();

const WHY_FIXED: Record<Exclude<ExpertFiles['origin'], 'own'>, string> = {
  builtin: 'It came with the app, so you can read it here but not change it.',
  folder: 'It is loaded from a folder on this laptop. Change it there and restart the app.',
  role: 'The app writes these files from the Role tab. Change the role there.',
};

/** The File tab: the real files of the expert, in an editor. */
export function ExpertFileTab(props: {
  id: string;
  name: string;
  onPage: (page: ExpertPage) => void;
}): JSX.Element {
  const { id } = props;
  const { result, reload } = useLoad(() => fetchExpertFiles(id), `files-${id}`);
  const [round, setRound] = useState(0);
  if (result.state === 'loading') return <Loading what="the file" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;
  const data = result.data;
  const fixed = data.origin === 'own' ? null : WHY_FIXED[data.origin];
  return (
    <>
      <div className="xp-filebar">
        <p>
          <strong>{id}.expert</strong>
          <span className="muted">
            {fixed ?? 'You can change everything here.'}
            {fixed && data.origin !== 'role' ? ' To change it, make your own copy.' : ''}
          </span>
        </p>
        <div className="xp-actions">
          <a className="btn" href={expertFileUrl(id)} download={`${id}.expert`}>
            <Icon name="download" size="sm" />
            Download
          </a>
          <CopyExpert
            id={id}
            name={props.name}
            label={fixed ? 'Make my own copy' : 'Make a copy'}
          />
        </div>
      </div>
      {fixed ? (
        <FileBrowser files={data.files} problems={[]} version={0} />
      ) : (
        <OwnFiles
          key={round}
          data={data}
          onPage={(page) => {
            props.onPage(page);
            reload();
            setRound((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

function CopyExpert(props: { id: string; name: string; label: string }): JSX.Element {
  const { refresh } = useCore();
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (name === null) {
    return (
      <button type="button" className="btn" onClick={() => setName(`My ${props.name}`)}>
        <Icon name="copy" size="sm" />
        {props.label}
      </button>
    );
  }
  const copy = async (): Promise<void> => {
    try {
      const page = await copyExpert(props.id, name);
      await refresh();
      window.location.hash = expertHash(page.expert.id, 'file');
    } catch (error) {
      setProblem(errorText(error));
    }
  };
  return (
    <form
      className="xp-copy"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() !== '') void copy();
      }}
    >
      <label htmlFor="xp-copy">Name of your copy</label>
      <input
        id="xp-copy"
        type="text"
        maxLength={60}
        autoFocus
        autoComplete="off"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" className="btn primary" disabled={name.trim() === ''}>
        Make copy
      </button>
      <button type="button" className="btn" onClick={() => setName(null)}>
        Cancel
      </button>
      {problem ? <Failure message={problem} /> : null}
    </form>
  );
}

type Asking = 'wider' | 'remove' | 'back' | null;

function OwnFiles(props: { data: ExpertFiles; onPage: (page: ExpertPage) => void }): JSX.Element {
  const { data } = props;
  const { refresh } = useCore();
  const [files, setFiles] = useState(() => drafts.get(data.id) ?? data.files);
  const [version, setVersion] = useState(0);
  const [check, setCheck] = useState<ExpertCheck | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const changed = !sameFiles(files, data.files);

  const change = (next: ExpertTextFile[]): void => {
    setFiles(next);
    setCheck(null);
    setAsking(null);
    drafts.set(data.id, next);
  };

  // Says what is wrong a moment after the last key, long before saving.
  useEffect(() => {
    if (!changed) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      checkExpertFile({ files }, data.id).then(
        (found) => {
          if (current) setCheck(found);
        },
        () => undefined,
      );
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [files, changed, data.id]);

  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(errorText(error));
      setBusy(false);
    }
  };

  const save = (accept: boolean): Promise<void> =>
    act(async () => {
      const found = await checkExpertFile({ files }, data.id);
      setCheck(found);
      if (found.problems.length > 0 || (found.newAsks.length > 0 && !accept)) {
        setAsking(found.problems.length > 0 ? null : 'wider');
        setBusy(false);
        return;
      }
      const page = await saveExpertFiles(data.id, { files }, accept);
      drafts.delete(data.id);
      await refresh();
      props.onPage(page);
    });

  const discard = (): void => {
    drafts.delete(data.id);
    setFiles(data.files);
    setCheck(null);
    setAsking(null);
    setVersion((n) => n + 1);
  };

  const goBack = (): Promise<void> =>
    act(async () => {
      const page = await goBackExpert(data.id);
      drafts.delete(data.id);
      await refresh();
      props.onPage(page);
    });

  const remove = (): Promise<void> =>
    act(async () => {
      await removeExpert(data.id);
      drafts.delete(data.id);
      await refresh();
      window.location.hash = expertHash(null);
    });

  const problems = changed ? (check?.problems ?? []) : [];
  return (
    <>
      <FileBrowser files={files} problems={problems} version={version} onChange={change} />
      <Problems problems={problems} />
      {asking === 'wider' && check ? (
        <div className="xp-problems" role="alert">
          <strong>
            <Icon name="shield" size="sm" />
            This version also wants to
          </strong>
          <ul>
            {check.newAsks.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="xp-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void save(true)}
            >
              Allow and save
            </button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
      <div className="xp-actions">
        <button
          type="button"
          className="btn primary"
          disabled={!changed || busy || problems.length > 0 || asking === 'wider'}
          onClick={() => void save(false)}
        >
          <Icon name="success" size="sm" />
          Save
        </button>
        <button type="button" className="btn" disabled={!changed || busy} onClick={discard}>
          Undo my changes
        </button>
        {changed ? <span className="notice">Not saved yet</span> : null}
      </div>
      {problem ? <Failure message={problem} /> : null}
      <div className="xp-actions xp-remove">
        {asking === 'remove' || asking === 'back' ? (
          <>
            <span>
              {asking === 'remove'
                ? 'Remove this expert and its files? Its waiting tasks are cancelled. The history stays.'
                : 'Go back to the version before your last save? The version you have now is lost.'}
            </span>
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() => void (asking === 'remove' ? remove() : goBack())}
            >
              {asking === 'remove' ? 'Remove expert' : 'Go back'}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {data.canGoBack ? (
              <button type="button" className="btn" onClick={() => setAsking('back')}>
                <Icon name="history" size="sm" />
                Earlier version
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => setAsking('remove')}>
              Remove this expert
            </button>
          </>
        )}
      </div>
    </>
  );
}
