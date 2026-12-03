/*
 * Purpose: check reviewer assignments and the final publication decision.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/passwords.js';
import { readPaper } from '../src/services/papers.js';
import { saveRecommendation } from '../src/services/reviews.js';
import {
  systemRecommendation,
  readChairPaper,
  assignReviewers,
  decidePaper,
} from '../src/services/chair.js';
const password = 'Chair-test-password!',
  hash = await hashPassword(password),
  deadline = Date.parse('2027-05-01T17:00:00Z');
async function fixture(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cis425-chair-')),
    filename = path.join(dir, 'db.sqlite');
  let db = openDatabase(filename);
  migrate(db);
  for (const [name, role] of [
    ['chair', 'Program Chair'],
    ['otherchair', 'Program Chair'],
    ['author', 'Author'],
    ['r1', 'Reviewer'],
    ['r2', 'Reviewer'],
    ['r3', 'Reviewer'],
    ['admin', 'Administrator'],
  ]) {
    db.prepare('INSERT INTO Account VALUES (?,?,?,?,?)').run(
      name,
      hash,
      name,
      'Test',
      `${name}@example.test`,
    );
    db.prepare('INSERT INTO AccountRole VALUES (?,?)').run(name, role);
  }
  for (const [i, name] of [
    [1, 'chair'],
    [2, 'otherchair'],
  ]) {
    db.prepare('INSERT INTO ChairProfile VALUES (?,?,?)').run(name, 'Professor', 'University');
    db.prepare('INSERT INTO Conference VALUES (?,?,?,?,?,?,?,?,?,?)').run(
      i,
      `Conference ${i}`,
      'City',
      'MI',
      'USA',
      '2027-06-01',
      '2027-06-02',
      '2027-04-01T17:00:00Z',
      '2027-05-01T17:00:00Z',
      name,
    );
    db.prepare(
      'INSERT INTO Paper (paper_id,conference_id,paper_title,paper_file,original_filename,file_size_bytes) VALUES (?,?,?,?,?,?)',
    ).run(i, i, `Paper ${i}`, `${i}.pdf`, 'paper.pdf', 10);
    db.prepare('INSERT INTO PaperAuthor VALUES (?,?,?)').run(i, 'author', 'Submitting Author');
    writeFileSync(path.join(dir, `${i}.pdf`), 'PDF fixture');
  }
  let time = deadline - 1000,
    server,
    base;
  async function start() {
    server = createApp(db, { uploadDirectory: dir, now: () => time }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  await start();
  t.after(async () => {
    await new Promise((r) => server.close(r));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const client = () => ({
    cookie: '',
    csrf: '',
    async request(url, method = 'GET', data, token = this.csrf) {
      const response = await fetch(base + url, {
        method,
        redirect: 'manual',
        headers: { Cookie: this.cookie, 'X-CSRF-Token': token, 'Content-Type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      if (response.headers.get('set-cookie'))
        this.cookie = response.headers.get('set-cookie').split(';')[0];
      const body = response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : await response.text();
      if (body.csrf) this.csrf = body.csrf;
      return { status: response.status, body };
    },
    async login(username) {
      await this.request('/api/auth/session');
      assert.equal(
        (await this.request('/api/auth/login', 'POST', { username, password })).status,
        200,
      );
    },
  });
  return {
    get db() {
      return db;
    },
    client,
    now: () => time,
    setTime: (v) => {
      time = v;
    },
    async restart() {
      await new Promise((r) => server.close(r));
      db.close();
      db = openDatabase(filename);
      migrate(db);
      await start();
    },
  };
}
test('system recommendation covers all 27 complete combinations and incomplete reviews', () => {
  for (const a of ['Accept', 'Neutral', 'Reject'])
    for (const b of ['Accept', 'Neutral', 'Reject'])
      for (const c of ['Accept', 'Neutral', 'Reject']) {
        const accepts = [a, b, c].filter((v) => v === 'Accept').length;
        assert.equal(
          systemRecommendation([a, b, c]).value,
          accepts === 3 ? 'Publish' : accepts === 2 ? 'Pending' : 'Do Not Publish',
        );
      }
  for (const values of [[], ['Accept'], ['Reject', 'Reject'], ['Reject', 'Reject', null]])
    assert.equal(systemRecommendation(values).value, 'Pending');
});
test('Chair ownership and role checks cover list, detail, candidates, file, assignment and decision routes', async (t) => {
  const f = await fixture(t),
    chair = f.client();
  await chair.login('chair');
  assert.equal((await chair.request('/chair')).status, 200);
  assert.equal((await chair.request('/pages/chair.html')).status, 404);
  assert.deepEqual(
    (await chair.request('/api/chair/papers')).body.papers.map((p) => p.paper_id),
    [1],
  );
  assert.equal((await chair.request('/api/chair/papers/1/file')).status, 200);
  for (const suffix of ['', '/reviewers', '/file'])
    assert.equal((await chair.request('/api/chair/papers/2' + suffix)).status, 404);
  for (const suffix of ['assignments', 'decision'])
    assert.equal((await chair.request('/api/chair/papers/2/' + suffix, 'POST', {})).status, 404);
  assert.equal(
    (
      await chair.request(
        '/api/chair/papers/1/assignments',
        'POST',
        { reviewers: ['r1', 'r2', 'r3'] },
        'bad',
      )
    ).status,
    403,
  );
  for (const name of ['author', 'r1', 'admin']) {
    const u = f.client();
    await u.login(name);
    assert.equal((await u.request('/chair')).status, 403);
    assert.equal((await u.request('/api/chair/papers')).status, 403);
    assert.equal(
      (await u.request('/api/chair/papers/1/decision', 'POST', { decision: 'Publish' })).status,
      403,
    );
  }
  assert.equal((await f.client().request('/api/chair/papers')).status, 401);
});
test('assignments require exactly three distinct reviewers, roll back failures, and reject replacements', async (t) => {
  const f = await fixture(t);
  for (const names of [
    [],
    ['r1', 'r2'],
    ['r1', 'r1', 'r2'],
    ['r1', 'r2', 'author'],
    ['r1', 'r2', 'missing'],
  ])
    assert.throws(() => assignReviewers(f.db, 1, 'chair', names, f.now));
  assert.equal(f.db.prepare('SELECT count(*) n FROM ReviewAssignment').get().n, 0);
  f.db.exec(
    "CREATE TRIGGER fail_assignment BEFORE INSERT ON ReviewAssignment WHEN NEW.reviewer_username='r3' BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  assert.throws(() => assignReviewers(f.db, 1, 'chair', ['r1', 'r2', 'r3'], f.now), /test failure/);
  assert.equal(f.db.prepare('SELECT count(*) n FROM ReviewAssignment').get().n, 0);
  f.db.exec('DROP TRIGGER fail_assignment');
  const chair = f.client();
  await chair.login('chair');
  assert.equal(
    (
      await chair.request('/api/chair/papers/1/assignments', 'POST', {
        reviewers: ['r1', 'r2', 'r3'],
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await chair.request('/api/chair/papers/1/assignments', 'POST', {
        reviewers: ['r1', 'r2', 'r3'],
      })
    ).status,
    409,
  );
  f.setTime(deadline);
  assert.throws(
    () => assignReviewers(f.db, 2, 'otherchair', ['r1', 'r2', 'r3'], f.now),
    /deadline/,
  );
});
test('complete HTTP review-to-decision flow preserves reviews, updates Author status and survives restart', async (t) => {
  const f = await fixture(t),
    chair = f.client();
  await chair.login('chair');
  await chair.request('/api/chair/papers/1/assignments', 'POST', { reviewers: ['r1', 'r2', 'r3'] });
  assert.equal(
    (await chair.request('/api/chair/papers/1/decision', 'POST', { decision: 'Publish' })).status,
    409,
  );
  for (const name of ['r1', 'r2', 'r3']) {
    const r = f.client();
    await r.login(name);
    assert.equal(
      (
        await r.request('/api/reviewer/papers/1/recommendation', 'PUT', {
          recommendation: 'Accept',
        })
      ).status,
      200,
    );
  }
  const before = (await chair.request('/api/chair/papers/1')).body.paper;
  assert.equal(before.completed_reviews, 3);
  assert.equal(before.system_recommendation.value, 'Publish');
  assert.equal(readPaper(f.db, 1, 'author').status, 'Under Review');
  assert.equal(
    (await chair.request('/api/chair/papers/1/decision', 'POST', { decision: 'Pending' })).status,
    400,
  );
  const result = await chair.request('/api/chair/papers/1/decision', 'POST', {
    decision: 'Do Not Publish',
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.paper.reviews, before.reviews);
  assert.equal(readPaper(f.db, 1, 'author').status, 'Do Not Publish');
  assert.throws(() => saveRecommendation(f.db, 1, 'r1', 'Neutral', f.now), /locked/);
  assert.equal(
    (await chair.request('/api/chair/papers/1/decision', 'POST', { decision: 'Publish' })).status,
    409,
  );
  await f.restart();
  assert.equal(readChairPaper(f.db, 1, 'chair').final_decision, 'Do Not Publish');
  assert.equal(readPaper(f.db, 1, 'author').status, 'Do Not Publish');
});
test('complete Pending reviews allow a Chair decision; failed decision leaves reviews and status unchanged', async (t) => {
  const f = await fixture(t);
  assignReviewers(f.db, 1, 'chair', ['r1', 'r2', 'r3'], f.now);
  for (const [name, value] of [
    ['r1', 'Accept'],
    ['r2', 'Accept'],
    ['r3', 'Neutral'],
  ])
    saveRecommendation(f.db, 1, name, value, f.now);
  assert.equal(readChairPaper(f.db, 1, 'chair', f.now()).system_recommendation.value, 'Pending');
  f.db.exec(
    "CREATE TRIGGER fail_decision BEFORE INSERT ON PublicationDecision BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  assert.throws(() => decidePaper(f.db, 1, 'chair', 'Publish', f.now), /test failure/);
  assert.equal(readPaper(f.db, 1, 'author').status, 'Under Review');
  f.db.exec('DROP TRIGGER fail_decision');
  assert.equal(decidePaper(f.db, 1, 'chair', 'Publish', f.now).final_decision, 'Publish');
  assert.equal(
    f.db.prepare("SELECT recommendation FROM ReviewAssignment WHERE reviewer_username='r3'").get()
      .recommendation,
    'Neutral',
  );
});
