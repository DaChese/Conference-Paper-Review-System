/*
 * Purpose: check production startup and sessions after a restart.
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const volume = mkdtempSync(path.join(os.tmpdir(), 'cprs-hosted-start-'));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const env = {
  ...process.env,
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  PORT: String(port),
  RAILWAY_ENVIRONMENT_ID: 'isolated-verification',
  RAILWAY_VOLUME_MOUNT_PATH: volume,
  SESSION_SECRET: randomBytes(48).toString('hex'),
  TRUST_PROXY_HOPS: '1',
  DATABASE_PATH: path.join(volume, 'conference.sqlite'),
  UPLOAD_DIRECTORY: path.join(volume, 'uploads'),
};
const base = `http://127.0.0.1:${port}`;
let child;
async function start() {
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Production startup timed out.')), 15000);
    child.stdout.on('data', (chunk) => {
      log += chunk.toString();
      if (log.includes('Conference Paper Review System:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', () => {});
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Production startup exited: ${code}`));
    });
  });
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  }
}
try {
  await start();
  assert.equal((await fetch(base + '/health')).status, 200);
  for (const name of ['conference.sqlite', 'sessions.sqlite', 'uploads'])
    assert.ok(existsSync(path.join(volume, name)), name);
  // Use the real account command with the same data location as the server.
  const setup = spawn(process.execPath, ['scripts/create-admin.js', 'smoke-admin'], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  setup.stdout.on('data', (chunk) => {
    output += chunk;
  });
  setup.stderr.on('data', () => {});
  const [code] = await once(setup, 'exit');
  assert.equal(code, 0);
  const password = /Password: (.+)/.exec(output)?.[1];
  assert.ok(password);
  const headers = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '203.0.113.19' };
  const session = await fetch(base + '/api/auth/session', { headers });
  assert.match(session.headers.get('set-cookie'), /; Secure/);
  const csrf = (await session.json()).csrf;
  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: {
      ...headers,
      Cookie: session.headers.get('set-cookie').split(';')[0],
      'X-CSRF-Token': csrf,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username: 'smoke-admin', password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  await stop();
  await start();
  const restored = await fetch(base + '/api/auth/session', {
    headers: { ...headers, Cookie: cookie },
  });
  assert.equal((await restored.json()).user.username, 'smoke-admin');
  console.log(
    'PASS: real production startup, mounted paths, migrations, admin CLI, HTTPS proxy login, secure cookie, and authenticated session after process restart.',
  );
} finally {
  await stop();
  rmSync(volume, { recursive: true, force: true });
}
