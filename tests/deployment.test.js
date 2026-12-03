/*
 * Purpose: check hosted settings, secure cookies, and session persistence.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { SQLiteSessionStore } from '../src/db/session-store.js';
import { hashPassword } from '../src/services/passwords.js';

const secret = 'deployment-test-secret-with-more-than-32-characters';
test('Railway configuration keeps all data on its volume and rejects unsafe startup settings', () => {
  const volume = path.join(os.tmpdir(), 'railway-config-test');
  const env = {
    NODE_ENV: 'production',
    SESSION_SECRET: secret,
    RAILWAY_ENVIRONMENT_ID: 'test',
    RAILWAY_VOLUME_MOUNT_PATH: volume,
    TRUST_PROXY_HOPS: '1',
    PORT: '8080',
  };
  const config = readConfig(env);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 8080);
  assert.equal(config.secureCookie, true);
  assert.equal(config.trustProxy, 1);
  assert.equal(config.databasePath, path.join(volume, 'conference.sqlite'));
  assert.equal(config.uploadDirectory, path.join(volume, 'uploads'));
  assert.throws(
    () => readConfig({ ...env, RAILWAY_VOLUME_MOUNT_PATH: '' }),
    /Attach a Railway volume/,
  );
  assert.throws(() => readConfig({ ...env, SESSION_SECRET: '' }), /SESSION_SECRET/);
  assert.throws(
    () => readConfig({ ...env, DATABASE_PATH: path.join(volume, '..', 'lost.sqlite') }),
    /inside the Railway volume/,
  );
  assert.throws(
    () => readConfig({ ...env, UPLOAD_DIRECTORY: path.join(volume, '..', 'lost-uploads') }),
    /inside the Railway volume/,
  );
  for (const PORT of ['bad', '0', '-1', '65536', '1.5'])
    assert.throws(() => readConfig({ PORT }), /PORT/);
  for (const TRUST_PROXY_HOPS of ['true', '-1', '1.5', '6'])
    assert.throws(() => readConfig({ TRUST_PROXY_HOPS }), /TRUST_PROXY_HOPS/);
  assert.equal(readConfig({}).host, '127.0.0.1');
  assert.equal(readConfig({}).secureCookie, false);
});

test('production HTTPS proxy login, secure cookies, session restart persistence, logout and readiness', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'cprs-production-'));
  const dbPath = path.join(directory, 'conference.sqlite');
  const sessionPath = path.join(directory, 'sessions.sqlite');
  let db, store, server, base;
  const start = async () => {
    db = openDatabase(dbPath);
    migrate(db);
    store = new SQLiteSessionStore(sessionPath);
    server = createApp(db, {
      production: true,
      secureCookie: true,
      trustProxy: 1,
      secret,
      store,
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  };
  const stop = async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    if (store.db.open) store.close();
  };
  t.after(async () => {
    if (server?.listening) await stop();
    rmSync(directory, { recursive: true, force: true });
  });
  await start();
  db.prepare('INSERT INTO Account VALUES (?,?,?,?,?)').run(
    'host-admin',
    await hashPassword('Hosted-test-password!'),
    'Test',
    'Admin',
    'test@example.test',
  );
  db.prepare('INSERT INTO AccountRole VALUES (?,?)').run('host-admin', 'Administrator');
  const healthy = await fetch(base + '/health');
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get('set-cookie'), null);
  assert.match(healthy.headers.get('strict-transport-security'), /max-age/);
  const plainHttp = await fetch(base + '/api/auth/session');
  assert.equal(plainHttp.headers.get('set-cookie'), null);
  const headers = { 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '203.0.113.25' };
  const initial = await fetch(base + '/api/auth/session', { headers });
  const setCookie = initial.headers.get('set-cookie');
  assert.match(setCookie, /; Secure/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  let cookie = setCookie.split(';')[0];
  const initialCsrf = (await initial.json()).csrf;
  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: {
      ...headers,
      Cookie: cookie,
      'Content-Type': 'application/json',
      'X-CSRF-Token': initialCsrf,
    },
    body: JSON.stringify({ username: 'host-admin', password: 'Hosted-test-password!' }),
  });
  assert.equal(login.status, 200);
  const signedInCookie = login.headers.get('set-cookie').split(';')[0];
  assert.notEqual(signedInCookie, cookie);
  cookie = signedInCookie;
  const csrf = (await login.json()).csrf;
  await stop();
  await start();
  const session = await fetch(base + '/api/auth/session', {
    headers: { ...headers, Cookie: cookie },
  });
  assert.equal((await session.json()).user.username, 'host-admin');
  const admin = await fetch(base + '/api/admin/conferences', {
    headers: { ...headers, Cookie: cookie },
  });
  assert.equal(admin.status, 200);
  const logout = await fetch(base + '/api/auth/logout', {
    method: 'POST',
    headers: {
      ...headers,
      Cookie: cookie,
      'X-CSRF-Token': csrf,
    },
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /; Secure/);
  assert.equal(
    (await fetch(base + '/api/admin/conferences', { headers: { ...headers, Cookie: cookie } }))
      .status,
    401,
  );
  store.close();
  assert.equal((await fetch(base + '/health')).status, 503);
});

test('forwarded HTTPS is ignored without a trusted proxy', async (t) => {
  const db = openDatabase(':memory:');
  migrate(db);
  const server = createApp(db, { secureCookie: true, secret }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/session`, {
    headers: { 'X-Forwarded-Proto': 'https' },
  });
  assert.equal(response.headers.get('set-cookie'), null);
});
