#!/usr/bin/env node
// Boots the built API on a throwaway data directory and exercises the main
// routes end to end (no model, no browser, no network). Run after `pnpm build`.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

const dataDir = mkdtempSync(join(tmpdir(), 'alter-ego-smoke-'));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = spawn('node', ['apps/api/dist/main.js'], {
  cwd: root,
  env: { ...process.env, ALTER_EGO_DATA_DIR: dataDir, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
  if (!ok) failures += 1;
}

async function stop() {
  server.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      server.kill('SIGKILL');
      resolve();
    }, 5000);
    server.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  rmSync(dataDir, { recursive: true, force: true });
}

try {
  for (let i = 0; i < 60 && !log.includes('listening'); i += 1) {
    await new Promise((r) => setTimeout(r, 250));
  }
  check('server starts', log.includes('listening'), log.slice(-300));

  const get = (path, headers = {}) => fetch(base + path, { headers });
  const health = await get('/api/health');
  check('GET /api/health is 200', health.status === 200);

  const page = await get('/');
  check('serves the web app', page.status === 200 && (await page.text()).includes('alter-ego'));

  const status = await (await get('/api/auth/status')).json();
  check('fresh install is not configured', status.configured === false);

  const anon = await get('/api/agent/tasks');
  check('agent routes require a session', anon.status === 401);

  const setup = await fetch(`${base}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ passphrase: 'smoke-test-passphrase' }),
  });
  const session = await setup.json();
  const cookie = (setup.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  check('first-launch setup works', setup.status < 300 && typeof session.csrfToken === 'string');

  const authed = { Cookie: cookie, Origin: base, 'X-CSRF-Token': session.csrfToken };
  const settings = await (await get('/api/agent/settings', authed)).json();
  check(
    'agent settings default to autopilot on',
    settings.paused === false && settings.dailyCap === 20,
  );

  const created = await fetch(`${base}/api/agent/tasks`, {
    method: 'POST',
    headers: { ...authed, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'gmail_read', payload: { query: 'from:example', maxResults: 3 } }),
  });
  const task = await created.json();
  check('queues a task', created.status < 300 && task.status === 'queued');

  const tasks = await (await get('/api/agent/tasks', authed)).json();
  check('lists the queued task', Array.isArray(tasks) && tasks.length === 1);

  const bad = await fetch(`${base}/api/agent/tasks`, {
    method: 'POST',
    headers: { ...authed, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'linkedin_apply', payload: { jobUrl: 'http://evil.example' } }),
  });
  check('rejects an invalid task', bad.status === 400);

  const runner = await (await get('/api/agent/runner', authed)).json();
  check('runner is idle', runner.state === 'idle');

  const events = await (await get('/api/agent/events', authed)).json();
  check('event log is readable', Array.isArray(events));

  const noCsrf = await fetch(`${base}/api/agent/tasks/${task.id}/cancel`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: base },
  });
  check('state-changing calls need the CSRF token', noCsrf.status === 403);
} catch (error) {
  check('smoke test ran to the end', false, String(error));
} finally {
  await stop();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nsmoke test passed');
