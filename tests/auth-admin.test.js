/*
 * Purpose: check login, permissions, sessions, and conference setup.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { SQLiteSessionStore } from '../src/db/session-store.js';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/services/passwords.js';
import { createConference } from '../src/services/conferences.js';
import { requireRole } from '../src/middleware/auth.js';

const password = 'Testing-only-password!';
const hash = await hashPassword(password);
const valid = {
  conference_name: 'Information Systems Workshop',
  city: 'Dearborn',
  state: 'MI',
  country: 'USA',
  start_date: '2027-06-01',
  end_date: '2027-06-02',
  submission_deadline: '2027-04-01T23:00:00Z',
  review_deadline: '2027-05-01T23:00:00Z',
  first_name: 'Riley',
  last_name: 'Diaz',
  email: 'riley@example.test',
  professional_title: 'Professor',
  affiliation: 'Test University',
};

function seed(db) {
  migrate(db);
  for (const [username, role] of [
    ['admin', 'Administrator'],
    ['author', 'Author'],
    ['reviewer', 'Reviewer'],
    ['chair', 'Program Chair'],
  ]) {
    db.prepare('INSERT INTO Account VALUES (?, ?, ?, ?, ?)').run(
      username,
      hash,
      username,
      'Test',
      `${username}@example.test`,
    );
    db.prepare('INSERT INTO AccountRole VALUES (?, ?)').run(username, role);
  }
}
async function start(db, options) {
  const server = createApp(db, options).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
async function fixture(t) {
  const db = openDatabase(':memory:');
  seed(db);
  const server = await start(db);
  t.after(async () => {
    await server.close();
    db.close();
  });
  return { db, ...server };
}
function client(base) {
  return {
    cookie: '',
    csrf: '',
    base,
    async request(url, method = 'GET', data, csrf = this.csrf) {
      const response = await fetch(this.base + url, {
        method,
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json',
          Cookie: this.cookie,
          'X-CSRF-Token': csrf,
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const cookie = response.headers.get('set-cookie');
      if (cookie) this.cookie = cookie.split(';')[0];
      const body = response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : await response.text();
      if (body.csrf) this.csrf = body.csrf;
      return { response, body, status: response.status };
    },
    async login(username = 'admin', suppliedPassword = password) {
      await this.request('/api/auth/session');
      return this.request('/api/auth/login', 'POST', { username, password: suppliedPassword });
    },
  };
}

test('passwords use independent random salts, verify correctly, and reject malformed hashes', async () => {
  const second = await hashPassword(password);
  assert.notEqual(second, hash);
  assert.ok(!hash.includes(password));
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('incorrect', hash), false);
  assert.equal(await verifyPassword(password, 'plaintext'), false);
  assert.equal(await verifyPassword(null, hash), false);
  await assert.rejects(hashPassword('short'));
});

test('login rotates session ID; logout destroys session and prevents cookie replay', async (t) => {
  const { base } = await fixture(t);
  const user = client(base);
  await user.request('/api/auth/session');
  const before = user.cookie;
  assert.equal((await user.login()).status, 200);
  assert.notEqual(user.cookie, before);
  const session = await user.request('/api/auth/session');
  assert.deepEqual(session.body.user.roles, ['Administrator']);
  assert.equal(JSON.stringify(session.body).includes('password'), false);
  const signedInCookie = user.cookie;
  assert.equal((await user.request('/api/auth/logout', 'POST')).status, 200);
  user.cookie = signedInCookie;
  assert.equal((await user.request('/api/admin/conferences')).status, 401);
});

test('wrong password and unknown username give the same clear error', async (t) => {
  const { base } = await fixture(t);
  const user = client(base);
  const wrong = await user.login('admin', 'wrong-password');
  const missing = await user.login('missing', password);
  assert.equal(wrong.status, 401);
  assert.equal(missing.status, 401);
  assert.deepEqual(wrong.body, missing.body);
  assert.equal((await user.request('/api/auth/session')).body.user, null);
});

test('anonymous access, CSRF protection, protected HTML, and cookie flags', async (t) => {
  const { base } = await fixture(t);
  const user = client(base);
  assert.equal((await user.request('/api/admin/conferences')).status, 401);
  const state = await user.request('/api/auth/session');
  const cookie = state.response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.equal(
    (await user.request('/api/auth/login', 'POST', { username: 'admin', password }, 'bad')).status,
    403,
  );
  assert.equal((await user.request('/admin')).status, 302);
  assert.equal((await user.request('/pages/admin.html')).status, 404);
  await user.login();
  assert.equal((await user.request('/api/admin/conferences', 'POST', valid, '')).status, 403);
  assert.equal(
    (await user.request('/api/admin/conferences')).response.headers.get('cache-control'),
    'no-store',
  );
});

test('all four roles can log in, but only administrators can create or list conferences', async (t) => {
  const { base } = await fixture(t);
  for (const username of ['admin', 'author', 'reviewer', 'chair']) {
    const user = client(base);
    assert.equal((await user.login(username)).status, 200);
    assert.equal(
      (await user.request('/api/admin/conferences')).status,
      username === 'admin' ? 200 : 403,
    );
    assert.equal(
      (await user.request('/api/admin/conferences', 'POST', valid)).status,
      username === 'admin' ? 201 : 403,
    );
    assert.equal((await user.request('/admin')).status, username === 'admin' ? 200 : 403);
  }
});

test('role middleware recognizes all memberships and rejects the other roles', () => {
  for (const role of ['Administrator', 'Author', 'Reviewer', 'Program Chair']) {
    let passed = false,
      status;
    const res = {
      status(code) {
        status = code;
        return this;
      },
      json() {},
    };
    requireRole(role)({ user: { roles: [role] } }, res, () => {
      passed = true;
    });
    assert.equal(passed, true);
    requireRole(role)({ user: { roles: [] } }, res, () => assert.fail());
    assert.equal(status, 403);
    requireRole(role)({}, res, () => assert.fail());
    assert.equal(status, 401);
  }
});

test('valid setup links all records, returns unique credentials once, and supports Chair login', async (t) => {
  const { base, db } = await fixture(t);
  const user = client(base);
  await user.login();
  const first = await user.request('/api/admin/conferences', 'POST', valid);
  const second = await user.request('/api/admin/conferences', 'POST', valid);
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.body.username, second.body.username);
  const row = db
    .prepare(
      `SELECT a.password_hash, cp.affiliation, c.chair_username, ar.role_name FROM Conference c
    JOIN Account a ON a.username=c.chair_username JOIN ChairProfile cp ON cp.username=a.username
    JOIN AccountRole ar ON ar.username=a.username WHERE c.conference_id=?`,
    )
    .get(first.body.conference_id);
  assert.equal(row.role_name, 'Program Chair');
  assert.equal(row.affiliation, valid.affiliation);
  assert.equal(await verifyPassword(first.body.password, row.password_hash), true);
  assert.notEqual(first.body.password, row.password_hash);
  const list = await user.request('/api/admin/conferences');
  assert.equal(list.body.conferences.length, 2);
  assert.equal(JSON.stringify(list.body).includes(first.body.password), false);
  const chair = client(base);
  assert.equal((await chair.login(first.body.username, first.body.password)).status, 200);
  assert.equal((await chair.request('/api/admin/conferences')).status, 403);
});

test('missing and invalid fields return field errors without partial records', async (t) => {
  const { base, db } = await fixture(t);
  const user = client(base);
  await user.login();
  const inputs = [
    {},
    null,
    { ...valid, email: 'bad' },
    { ...valid, start_date: '2027-02-30' },
    { ...valid, end_date: '2026-01-01' },
    { ...valid, review_deadline: valid.submission_deadline },
    { ...valid, review_deadline: '2027-05-01T25:00:00Z' },
    { ...valid, conference_name: ' ' },
    { ...valid, affiliation: 42 },
  ];
  for (const input of inputs) {
    const result = await user.request('/api/admin/conferences', 'POST', input);
    assert.equal(result.status, 400);
    assert.ok(result.body.error);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM Conference').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM Account').get().n, 4);
});

test('database failure at Chair or Conference insertion rolls back the complete setup', async (t) => {
  const { db } = await fixture(t);
  for (const table of ['ChairProfile', 'Conference']) {
    db.exec(
      `CREATE TRIGGER simulate_failure BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`,
    );
    await assert.rejects(createConference(db, valid), /simulated failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM Account').get().n, 4);
    assert.equal(db.prepare('SELECT count(*) AS n FROM AccountRole').get().n, 4);
    assert.equal(db.prepare('SELECT count(*) AS n FROM ChairProfile').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM Conference').get().n, 0);
    db.exec('DROP TRIGGER simulate_failure');
  }
});

test('database and authenticated session survive closing and restarting the application', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'cis425-auth-'));
  let db, store, server;
  try {
    db = openDatabase(path.join(directory, 'domain.sqlite'));
    seed(db);
    store = new SQLiteSessionStore(path.join(directory, 'sessions.sqlite'));
    const options = { store, secret: 'test-only-persistent-secret-of-at-least-32-characters' };
    server = await start(db, options);
    const user = client(server.base);
    await user.login();
    const created = await user.request('/api/admin/conferences', 'POST', valid);
    assert.equal(created.status, 201);
    await server.close();
    server = null;
    store.close();
    store = null;
    db.close();
    db = null;
    db = openDatabase(path.join(directory, 'domain.sqlite'));
    migrate(db);
    store = new SQLiteSessionStore(path.join(directory, 'sessions.sqlite'));
    server = await start(db, { ...options, store });
    user.base = server.base;
    const list = await user.request('/api/admin/conferences');
    assert.equal(list.status, 200);
    assert.equal(list.body.conferences.length, 1);
    const chair = client(server.base);
    assert.equal((await chair.login(created.body.username, created.body.password)).status, 200);
  } finally {
    if (server) await server.close();
    store?.close();
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('session refresh cannot resurrect logout, revive expiry, or overwrite newer data', async (t) => {
  const store = new SQLiteSessionStore(':memory:');
  t.after(() => store.close());
  const call = (method, ...args) =>
    new Promise((resolve, reject) =>
      store[method](...args, (error, value) => (error ? reject(error) : resolve(value))),
    );
  const stale = {
    cookie: { expires: new Date(Date.now() + 60000) },
    username: 'admin',
    csrf: 'old',
  };
  await call('set', 'live', { ...stale, csrf: 'new' });
  await call('touch', 'live', stale);
  assert.equal((await call('get', 'live')).csrf, 'new');
  await call('destroy', 'live');
  await call('touch', 'live', stale);
  assert.equal(await call('get', 'live'), null);
  await call('set', 'expired', { ...stale, cookie: { expires: new Date(Date.now() - 1000) } });
  await call('touch', 'expired', stale);
  assert.equal(await call('get', 'expired'), null);
});

test('HTTP role guards protect every future workspace and react to removed roles', async (t) => {
  const { base, db } = await fixture(t);
  for (const username of ['admin', 'author', 'reviewer', 'chair']) {
    const user = client(base);
    await user.login(username);
    for (const prefix of ['author', 'reviewer', 'chair']) {
      // Each workspace is available only to its corresponding role.
      assert.equal(
        (await user.request(`/api/${prefix}/papers`)).status,
        username === prefix ? 200 : 403,
      );
    }
  }
  const admin = client(base);
  await admin.login();
  db.prepare('DELETE FROM AccountRole WHERE username = ?').run('admin');
  assert.equal((await admin.request('/api/admin/conferences')).status, 403);
});
