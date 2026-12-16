import { useCallback, useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';
import type { AgentTask } from '@alter-ego/shared';
import { fetchAgentTasks } from '../api/agent';
import { tasksToRecords } from './mailJobs';

const POLL_MS = 3000;

type Tab = 'mail' | 'jobs';

interface MailJobsViewProps {
  onQueue: (kind: 'gmail_send' | 'linkedin_search') => void;
}

function matchesQuery(values: readonly string[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return values.some((value) => value.toLowerCase().includes(needle));
}

/** The Mail & Jobs view: only what the browser agent actually retrieved. */
export function MailJobsView({ onQueue }: MailJobsViewProps): JSX.Element {
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('mail');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTasks(await fetchAgentTasks());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(poll);
  }, [refresh]);

  const records = useMemo(() => {
    const parsed = tasksToRecords(tasks);
    return {
      mail: parsed.mails.filter((record) =>
        matchesQuery(
          [record.subject, record.contact, record.date, record.preview, record.link],
          query,
        ),
      ),
      jobs: parsed.jobs.filter((record) =>
        matchesQuery(
          [record.role, record.company, record.location, record.outcome, record.link],
          query,
        ),
      ),
    };
  }, [tasks, query]);

  const selectedMail = records.mail.find((record) => record.id === selectedId) ?? null;
  const selectedJob = records.jobs.find((record) => record.id === selectedId) ?? null;
  const current = tab === 'mail' ? records.mail : records.jobs;

  return (
    <section className="mj" aria-label="Mail & Jobs">
      <header className="mj-head">
        <h2 className="mj-title">Mail & Jobs</h2>
        <p className="mj-note">Recorded items only — nothing is synced live.</p>
      </header>

      <div className="mj-tabs" role="tablist" aria-label="Mail and jobs">
        {(['mail', 'jobs'] as const).map((value, index) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls={`mj-panel-${value}`}
            className={tab === value ? 'is-active' : ''}
            onClick={() => setTab(value)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
              event.preventDefault();
              setTab(index === 0 ? 'jobs' : 'mail');
            }}
          >
            {value === 'mail' ? 'Mail' : 'Jobs'}
          </button>
        ))}
      </div>

      <label className="mj-search">
        <span className="sr-only">Search {tab === 'mail' ? 'mail' : 'jobs'}</span>
        <input
          type="search"
          value={query}
          placeholder={`Search ${tab === 'mail' ? 'mail' : 'jobs'}…`}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedId(null);
          }}
        />
      </label>

      {error && <p className="mj-error">Retrieval failed. Prior records remain available.</p>}

      <div
        className="mj-body"
        role="tabpanel"
        id={`mj-panel-${tab}`}
        aria-label={tab === 'mail' ? 'Mail' : 'Jobs'}
      >
        {current.length === 0 ? (
          <p className="mj-empty">No mail/jobs retrieved yet.</p>
        ) : (
          <div className="mj-list">
            {tab === 'mail'
              ? records.mail.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={record.id === selectedId ? 'mj-item is-active' : 'mj-item'}
                    onClick={() => setSelectedId(record.id)}
                  >
                    <span className="mj-item-title">{record.subject || 'No subject'}</span>
                    <span className="mj-item-sub">{record.contact}</span>
                  </button>
                ))
              : records.jobs.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={record.id === selectedId ? 'mj-item is-active' : 'mj-item'}
                    onClick={() => setSelectedId(record.id)}
                  >
                    <span className="mj-item-title">{record.role || 'No role'}</span>
                    <span className="mj-item-sub">{record.company}</span>
                  </button>
                ))}
          </div>
        )}
      </div>
      {(selectedMail !== null || selectedJob !== null) && (
        <aside className="mj-detail" aria-label="Selected item">
          <dl className="mj-kv">
            {tab === 'mail' && selectedMail !== null && (
              <>
                <Field label="Subject" value={selectedMail.subject} />
                <Field label="From" value={selectedMail.contact} />
                <Field label="Date" value={selectedMail.date} />
                <Field label="Preview" value={selectedMail.preview} />
                <LinkField value={selectedMail.link} />
              </>
            )}
            {tab === 'jobs' && selectedJob !== null && (
              <>
                <Field label="Role" value={selectedJob.role} />
                <Field label="Company" value={selectedJob.company} />
                <Field label="Location" value={selectedJob.location} />
                <Field label="Outcome" value={selectedJob.outcome} />
                <LinkField value={selectedJob.link} />
              </>
            )}
          </dl>
          <div className="mj-actions">
            <button
              type="button"
              className="ag-primary"
              onClick={() => onQueue(tab === 'mail' ? 'gmail_send' : 'linkedin_search')}
            >
              {tab === 'mail' ? 'Queue send' : 'Queue search'}
            </button>
          </div>
        </aside>
      )}
    </section>
  );
}
function Field({ label, value }: { label: string; value: string }): JSX.Element | null {
  if (value === '') return null;
  return (
    <div className="mj-kv-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function LinkField({ value }: { value: string }): JSX.Element | null {
  if (value === '') return null;
  const http = /^https?:\/\//i.test(value);
  return (
    <div className="mj-kv-row">
      <dt>Link</dt>
      <dd>
        {http ? (
          <a href={value} target="_blank" rel="noopener noreferrer">
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}
