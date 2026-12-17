import { useState, type JSX } from 'react';
import type { ExpertCheck, ExpertSourceInput } from '@alter-ego/shared';
import { checkExpertFile, installExpert } from '../api/experts';
import { Icon } from '../components/Icon';
import { useCore } from '../core/CoreContext';
import { Failure } from './ExpertTabs';
import { FileBrowser, Problems } from './FileBrowser';
import { sourceFrom } from './expertFile';
import { expertHash } from './route';
import { errorText } from './useLoad';

interface Picked {
  source: ExpertSourceInput;
  check: ExpertCheck;
}

/** The page behind "Install expert": choose, see what it asks for, install. */
export function InstallExpert(): JSX.Element {
  const { refresh } = useCore();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [round, setRound] = useState(0);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = (list: FileList | null): void => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    void act(async () => {
      const source = await sourceFrom(files);
      setPicked({ source, check: await checkExpertFile(source) });
      setRound((n) => n + 1);
    });
  };

  const install = (source: ExpertSourceInput): Promise<void> =>
    act(async () => {
      // Everything it asks for is on this page, so pressing the button is the yes.
      const page = await installExpert(source, true);
      await refresh();
      window.location.hash = expertHash(page.expert.id, 'start');
    });

  const about = picked?.check.about ?? null;
  return (
    <>
      <header className="screen-head">
        <h1 className="screen-title">Install expert</h1>
        <p className="screen-lede">
          Choose an .expert file. You see what is in it and what it asks for before anything
          happens.
        </p>
      </header>
      <div
        className={over ? 'xp-drop over' : 'xp-drop'}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          choose(e.dataTransfer.files);
        }}
      >
        <Icon name="upload" size="lg" />
        <p>Drop an .expert file here, or choose it.</p>
        <div className="xp-actions">
          <label className="btn primary">
            Choose file
            <input
              type="file"
              accept=".expert,.tar"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                choose(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
          <label className="btn">
            Choose folder
            <input
              type="file"
              className="sr-only"
              disabled={busy}
              ref={(node) => node?.setAttribute('webkitdirectory', '')}
              onChange={(e) => {
                choose(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      {problem ? <Failure message={problem} /> : null}
      {picked ? (
        <>
          {about ? (
            <section className="xp-about-file" aria-label="What this expert is">
              <span className="xp-glyph big" aria-hidden="true">
                <Icon name={about.icon} size="lg" />
              </span>
              <div>
                <h2>
                  {about.name} <span className="muted">{about.version}</span>
                </h2>
                <p>{about.summary}</p>
                {about.asks.length > 0 ? (
                  <>
                    <h3>It may</h3>
                    <ul className="xp-asks">
                      {about.asks.map((line) => (
                        <li
                          key={line}
                          className={picked.check.newAsks.includes(line) ? 'new' : undefined}
                        >
                          {line}
                          {picked.check.newAsks.includes(line) ? (
                            <span className="chip warning">new</span>
                          ) : null}
                        </li>
                      ))}
                      {picked.check.newAsks
                        .filter((line) => !about.asks.includes(line))
                        .map((line) => (
                          <li key={line} className="new">
                            {line}
                            <span className="chip warning">new</span>
                          </li>
                        ))}
                    </ul>
                  </>
                ) : null}
                {about.notYet.length > 0 ? (
                  <p className="notice">
                    The app cannot do this yet: {about.notYet.join(', ')}. You can still install it.
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}
          <Problems problems={picked.check.problems} />
          {picked.check.problems.length === 0 ? (
            <div className="xp-actions">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => void install(picked.source)}
              >
                <Icon name="success" size="sm" />
                {picked.check.replaces ? `Replace version ${picked.check.replaces}` : 'Install'}
              </button>
              <button type="button" className="btn" onClick={() => setPicked(null)}>
                Cancel
              </button>
              <span className="muted">
                {picked.check.replaces
                  ? 'You can go back to the version you have now.'
                  : 'It stays off until you switch it on. Its instructions steer your clone, so read them first.'}
              </span>
            </div>
          ) : null}
          {picked.check.files.length > 0 ? (
            <FileBrowser
              files={picked.check.files}
              problems={picked.check.problems}
              version={round}
            />
          ) : null}
        </>
      ) : (
        <p className="muted">
          No file yet? Open any expert, choose File, and make your own copy. You can change it there
          and download it as an .expert file.
        </p>
      )}
    </>
  );
}
