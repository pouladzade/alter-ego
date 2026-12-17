import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Made-up copies of the two sites and a Chrome that cannot reach anything else:
 * an empty temporary profile in which every host name leads to this process.
 */
export interface FakeSites {
  cdpEndpoint: string;
  /** Everything that was "sent", as the site received it. */
  received: string[];
  stop(): Promise<void>;
}

const WORDS = {
  en: { open: 'Easy Apply', next: 'Next', submit: 'Submit application', phone: 'Phone' },
  de: { open: 'Einfach bewerben', next: 'Weiter', submit: 'Bewerbung senden', phone: 'Telefon' },
};

/** So much on one page that its description is too long for one answer to the model. */
const MANY_JOBS = `<ul>${Array.from(
  { length: 2500 },
  (_, n) => `<li><a href="/jobs/view/${n + 9000}/">Other job ${n} at Made Up Company ${n}</a></li>`,
).join('')}</ul>`;

/** Jobs from 200 up are shown in German; from 300 up in English, on a huge page that reacts late. */
function jobPage(id: string): string {
  const huge = Number(id) >= 300;
  const w = Number(id) >= 200 && !huge ? WORDS.de : WORDS.en;
  const late = (work: string): string => (huge ? `setTimeout(() => { ${work} }, 2500)` : work);
  return `<title>Job ${id}</title><h1>Developer ${id} at Example GmbH</h1>
    <a href="https://other.example/apply">Apply on company website</a>
    <button aria-label="${w.open} Developer ${id}" onclick="${late('dialog.showModal()')}"><span>${w.open}</span></button>
    <dialog id="dialog" aria-label="Apply to Example GmbH">
      <form onsubmit="send(); return false">
        <div id="one"><label>${w.phone} <input id="phone" required></label>
          <button type="button" onclick="${late('if (phone.value) { one.hidden = true; two.hidden = false }')}">${w.next}</button></div>
        <div id="two" hidden><p>Resume: example-resume.pdf</p>
          <label>City <input role="combobox" aria-expanded="false"></label>
          <button><svg width="12" height="12" role="img" aria-label="arrow"></svg><span>${w.submit}</span></button></div>
      </form></dialog><p id="done" role="status"></p>${huge ? MANY_JOBS : ''}
    <script>function send() {
      fetch('/sent', { method: 'POST', body: 'job ${id} phone ' + phone.value });
      dialog.close(); done.textContent = 'Application sent';
    }</script>`;
}

const MAIL_PAGE = `<title>Inbox</title><input type="search" aria-label="Search mail">
  <button onclick="box.hidden = false">Compose</button> <a href="/mail/u/0/?sent">Sent</a>
  <table><tr onclick="1"><td>HR</td><td>Please send documents</td></tr></table>
  <button>Archive</button>
  <div id="box" role="dialog" aria-label="New Message" hidden>
    <input role="combobox" aria-label="To recipients" id="to" aria-expanded="false">
    <input aria-label="Subject" id="subject">
    <div contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message Body" id="body"></div>
    <div role="button" tabindex="0" id="send" aria-label="Send ‪(Ctrl-Enter)‬">Send</div></div>
  <p id="done" role="status"></p>
  <script>
    function go() {
      fetch('/sent', { method: 'POST', body: ['mail', to.value, subject.value, body.innerText].join('|') });
      box.hidden = true; done.textContent = 'Message sent';
    }
    send.onclick = go;
    box.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.target === send)) go(); };
  </script>`;

const PEOPLE = [
  ['lena-beispiel', 'Lena Beispiel', 'Engineering Manager at Example GmbH, Berlin'],
  ['tom-muster', 'Tom Muster', 'Pastry chef, Hamburg'],
  ['mia-sample', 'Mia Sample', 'Head of Platform Engineering at Sample AG, Berlin'],
  ['ben-test', 'Ben Test', 'Technical recruiter for Node.js roles, Berlin'],
] as const;

/** People with a Connect button that asks for a note first, as the real site does. */
function peoplePage(invited: string[]): string {
  const cards = PEOPLE.map(([slug, name, role]) => {
    const pending = invited.includes(`invite ${slug}`);
    const label = pending ? `Pending, click to withdraw` : `Invite ${name} to connect`;
    return `<li><a href="https://www.linkedin.com/in/${slug}?x=1">${name}</a><p>${role}</p>
      <button aria-label="${label}" ${pending ? '' : `onclick="ask('${slug}', this)"`}>
        <span>${pending ? 'Pending' : 'Connect'}</span></button>
      <button aria-label="Follow ${name}" onclick="post('follow ${slug}')">Follow</button></li>`;
  });
  return `<title>People search</title><h1>People</h1>
    <input role="combobox" aria-label="Search" aria-expanded="false"><ul>${cards.join('')}</ul>
    <dialog id="note" aria-label="Add a note to your invitation?">
      <button>Add a note</button><button onclick="go()">Send without a note</button></dialog>
    <script>
      let slug, button;
      const post = (body) => fetch('/sent', { method: 'POST', body });
      function ask(s, b) { slug = s; button = b; note.showModal(); }
      function go() {
        post('invite ' + slug); note.close();
        button.setAttribute('aria-label', 'Pending, click to withdraw');
        button.textContent = 'Pending'; button.onclick = null;
      }
    </script>`;
}

/** A job without Easy Apply: "Apply" opens the website of the company in a new tab. */
const COMPANY_JOB = `<title>Job 401</title><h1>Platform Engineer at Example GmbH, Berlin</h1>
  <button aria-label="Apply to Platform Engineer at Example GmbH on company website"
    onclick="window.open('/safety/go/?url=https%3A%2F%2Fcareers.example-gmbh.com%2Fjobs%2F7')">Apply</button>
  <button>Save</button>`;

const CAREERS_PAGE = `<title>Example GmbH</title><h1>Platform Engineer</h1><p>Berlin, Node.js. Open.</p>
  <dialog open id="cookies"><p>We use cookies.</p><button onclick="cookies.close()">Accept all</button>
    <button onclick="cookies.close()">Reject all</button></dialog>
  <a href="https://apply.form-service.com/example/7">Apply now</a>`;

const COMPANY_FORM = `<title>Application</title><h1>Apply: Platform Engineer at Example GmbH</h1>
  <p><button>Sign in</button> <button>Apply with LinkedIn</button> or fill in the form as a guest.</p>
  <form onsubmit="send(); return false">
    <label>CV * <input type="file" id="cv" required></label>
    <label>Full name * <input id="who" required></label>
    <label>Email * <input id="mail" type="email" required></label>
    <label>City <input id="city"></label>
    <label>Notice period * <select id="notice" required><option value="">Choose</option>
      <option>Immediately</option><option>1 month</option><option>3 months</option></select></label>
    <label>Gender (voluntary) <select><option></option><option>Female</option><option>Male</option>
      <option>Prefer not to say</option></select></label>
    <label><input type="checkbox" id="privacy" required> I have read the privacy notice *</label>
    <label><input type="checkbox" id="news"> Send me the newsletter</label>
    <button>Apply</button></form><p id="done" role="status"></p>
  <script>async function send() {
    const file = cv.files[0];
    await fetch('/sent', { method: 'POST', body: ['company', file.name, await file.text(), who.value,
      mail.value, notice.value, news.checked ? 'newsletter' : 'no newsletter'].join('|') });
    document.querySelector('form').remove(); done.textContent = 'Thank you. We have received your application.';
  }</script>`;

export async function startFakeSites(): Promise<FakeSites> {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-fake-sites-'));
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=fake'],
      ...['-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')],
    ],
    { stdio: 'ignore' },
  );
  const received: string[] = [];
  const background: string[] = [];
  const server = https.createServer(
    { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) },
    (req, res) => {
      const url = new URL(req.url ?? '/', 'https://fake');
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
        req.on('end', () => {
          // Chrome's own background requests end up here too; only the pages use /sent.
          (url.pathname === '/sent' ? received : background).push(body);
          res.end('ok');
        });
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const job = /^\/jobs\/view\/(\d+)/.exec(url.pathname)?.[1];
      const list = (prefix: string): string =>
        received
          .filter((r) => r.startsWith(prefix))
          .map((r) => `<li>${r.replaceAll('<', '&lt;')}</li>`)
          .join('');
      if (req.headers.host?.startsWith('mail.google.com')) {
        res.end(url.searchParams.has('sent') ? `<h1>Sent</h1><ul>${list('mail')}</ul>` : MAIL_PAGE);
      } else if (url.pathname.startsWith('/safety/go')) {
        res.writeHead(302, { location: url.searchParams.get('url') ?? '/' }).end();
      } else if (req.headers.host?.startsWith('careers.')) {
        res.end(CAREERS_PAGE);
      } else if (req.headers.host?.startsWith('apply.')) {
        res.end(COMPANY_FORM);
      } else if (job === '401') {
        res.end(COMPANY_JOB);
      } else if (job !== undefined) {
        res.end(jobPage(job));
      } else if (url.pathname.startsWith('/search/results/people')) {
        res.end(peoplePage(received));
      } else if (url.pathname.startsWith('/my-items')) {
        res.end(`<h1>Applied jobs</h1><ul>${list('job')}</ul>`);
      } else {
        res.end('<h1>Start page</h1>');
      }
    },
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;

  const chrome: ChildProcess = spawn(
    process.env['ALTER_EGO_CHROME_PATH'] ?? 'google-chrome',
    [
      ...['--headless=new', '--no-first-run', '--disable-background-networking'],
      ...[`--user-data-dir=${join(dir, 'profile')}`, '--remote-debugging-port=0'],
      ...[`--host-resolver-rules=MAP * 127.0.0.1:${port}`, '--ignore-certificate-errors'],
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const cdpEndpoint = await new Promise<string>((resolve, reject) => {
    let log = '';
    chrome.on('error', reject);
    chrome.stderr?.on('data', (chunk: Buffer) => {
      log += chunk.toString('utf8');
      const found = /DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)/.exec(log)?.[1];
      if (found !== undefined) resolve(`http://${found}`);
    });
    setTimeout(() => reject(new Error('Chrome did not start')), 20_000).unref();
  });

  return {
    cdpEndpoint,
    received,
    stop: async () => {
      const gone = once(chrome, 'exit');
      chrome.kill();
      await gone;
      server.closeAllConnections();
      server.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
