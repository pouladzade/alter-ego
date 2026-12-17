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

/** Jobs from 200 up are shown in German. */
function jobPage(id: string): string {
  const w = Number(id) >= 200 ? WORDS.de : WORDS.en;
  return `<title>Job ${id}</title><h1>Developer ${id} at Example GmbH</h1>
    <a href="https://other.example/apply">Apply on company website</a>
    <button aria-label="${w.open} Developer ${id}" onclick="dialog.showModal()"><span>${w.open}</span></button>
    <dialog id="dialog" aria-label="Apply to Example GmbH">
      <form onsubmit="send(); return false">
        <div id="one"><label>${w.phone} <input id="phone" required></label>
          <button type="button" onclick="if (phone.value) { one.hidden = true; two.hidden = false }">${w.next}</button></div>
        <div id="two" hidden><p>Resume: example-resume.pdf</p>
          <label>City <input role="combobox" aria-expanded="false"></label>
          <button><svg width="12" height="12" role="img" aria-label="arrow"></svg><span>${w.submit}</span></button></div>
      </form></dialog><p id="done" role="status"></p>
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
      } else if (job !== undefined) {
        res.end(jobPage(job));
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
