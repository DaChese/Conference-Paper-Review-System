/*
 * Purpose: check review privacy, deadlines, and saved responses.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { createReviewerAssignments } from '../src/db/assignments.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/passwords.js';
import { readAssignedPaper, saveRecommendation } from '../src/services/reviews.js';
const password = 'Reviewer-test-password!';
const hash = await hashPassword(password);
const deadline = Date.parse('2027-05-01T17:00:00Z');
async function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'cis425-review-'));
  const filename = path.join(directory, 'domain.sqlite');
  let db = openDatabase(filename);
  migrate(db);
  for (const [name, role] of [
    ['r1', 'Reviewer'],
    ['r2', 'Reviewer'],
    ['r3', 'Reviewer'],
    ['other', 'Reviewer'],
    ['author', 'Author'],
    ['coauthor', 'Author'],
    ['admin', 'Administrator'],
    ['chair', 'Program Chair'],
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
  db.prepare('INSERT INTO ChairProfile VALUES (?,?,?)').run('chair', 'Professor', 'University');
  db.exec(
    "INSERT INTO Conference VALUES (1,'Workshop','Dearborn','MI','USA','2027-06-01','2027-06-02','2027-04-01T17:00:00Z','2027-05-01T17:00:00Z','chair')",
  );
  db.exec(
    "INSERT INTO Paper (paper_id,conference_id,paper_title,paper_file,original_filename,file_size_bytes) VALUES (1,1,'Assigned paper','sample.pdf','sample.pdf',12),(2,1,'Private paper','private.pdf','private.pdf',12)",
  );
  for (const name of ['author', 'coauthor'])
    db.prepare('INSERT INTO PaperAuthor VALUES (?,?,?)').run(
      1,
      name,
      name === 'author' ? 'Submitting Author' : 'Co-author',
    );
  createReviewerAssignments(db, 1, ['r1', 'r2', 'r3']);
  db.prepare('UPDATE ReviewAssignment SET recommendation=? WHERE reviewer_username=?').run(
    'Reject',
    'r2',
  );
  db.prepare('UPDATE ReviewAssignment SET recommendation=? WHERE reviewer_username=?').run(
    'Neutral',
    'r3',
  );
  writeFileSync(path.join(directory, 'sample.pdf'), '%PDF-test-fixture');
  let time = deadline - 1000,
    server,
    base;
  async function start() {
    server = createApp(db, { uploadDirectory: directory, now: () => time }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  }
  await start();
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(directory, { recursive: true, force: true });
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
      return { status: response.status, body, response };
    },
    async login(name) {
      await this.request('/api/auth/session');
      assert.equal(
        (await this.request('/api/auth/login', 'POST', { username: name, password })).status,
        200,
      );
    },
  });
  return {
    get db() {
      return db;
    },
    client,
    setTime: (v) => {
      time = v;
    },
    async restart() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      db = openDatabase(filename);
      migrate(db);
      await start();
    },
  };
}
test('Reviewer list/detail/download expose assigned papers and authors, but no other review responses', async (t) => {
  const f = await fixture(t),
    user = f.client();
  await user.login('r1');
  assert.equal((await user.request('/reviewer')).status, 200);
  assert.equal((await user.request('/pages/reviewer.html')).status, 404);
  for (const url of ['/api/reviewer/papers', '/api/reviewer/papers/1']) {
    const result = await user.request(url);
    assert.equal(result.status, 200);
    const p = result.body.paper || result.body.papers[0];
    assert.deepEqual(
      p.authors.map((a) => a.username),
      ['author', 'coauthor'],
    );
    assert.equal(p.recommendation, null);
    assert.equal(JSON.stringify(result.body).includes('Reject'), false);
    assert.equal(JSON.stringify(result.body).includes('Neutral'), false);
    assert.equal(JSON.stringify(result.body).includes('r2'), false);
    assert.equal(JSON.stringify(result.body).includes('paper_file'), false);
  }
  const file = await user.request('/api/reviewer/papers/1/file');
  assert.equal(file.status, 200);
  assert.equal(file.body, '%PDF-test-fixture');
  assert.equal(file.response.headers.get('cache-control'), 'no-store');
  assert.equal((await user.request('/api/reviewer/papers/2')).status, 404);
  assert.equal((await user.request('/api/reviewer/papers/2/file')).status, 404);
});
test('save and update affect only own assignment; result survives complete application restart', async (t) => {
  const f = await fixture(t),
    user = f.client();
  await user.login('r1');
  for (const choice of ['Accept', 'Neutral', 'Reject']) {
    const result = await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
      recommendation: choice,
      reviewer_username: 'r2',
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.paper.recommendation, choice);
    assert.equal(
      f.db.prepare("SELECT recommendation FROM ReviewAssignment WHERE reviewer_username='r2'").get()
        .recommendation,
      'Reject',
    );
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM ReviewAssignment').get().n, 3);
  await f.restart();
  const restored = f.client();
  await restored.login('r1');
  assert.equal(
    (await restored.request('/api/reviewer/papers/1')).body.paper.recommendation,
    'Reject',
  );
});
test('anonymous, wrong-role, unassigned, CSRF and malformed-choice requests cannot save', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.client().request('/api/reviewer/papers')).status, 401);
  for (const name of ['author', 'admin', 'chair', 'other']) {
    const user = f.client();
    await user.login(name);
    const expected = name === 'other' ? 404 : 403;
    assert.equal((await user.request('/api/reviewer/papers/1')).status, expected);
    assert.equal((await user.request('/api/reviewer/papers/1/file')).status, expected);
    assert.equal(
      (
        await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
          recommendation: 'Accept',
        })
      ).status,
      expected,
    );
  }
  const user = f.client();
  await user.login('r1');
  assert.equal(
    (
      await user.request(
        '/api/reviewer/papers/1/recommendation',
        'PUT',
        { recommendation: 'Accept' },
        'bad',
      )
    ).status,
    403,
  );
  for (const choice of [null, '', 'Publish', 'accept', [], {}])
    assert.equal(
      (
        await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
          recommendation: choice,
        })
      ).status,
      400,
    );
  assert.equal(readAssignedPaper(f.db, 1, 'r1', deadline - 1).recommendation, null);
});
test('review deadline allows saves immediately before it and rejects initial/updated reviews at the boundary', async (t) => {
  const f = await fixture(t),
    user = f.client();
  await user.login('r1');
  f.setTime(deadline - 1);
  assert.equal(
    (
      await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
        recommendation: 'Accept',
      })
    ).status,
    200,
  );
  f.setTime(deadline);
  assert.equal(
    (
      await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
        recommendation: 'Reject',
      })
    ).status,
    403,
  );
  assert.equal((await user.request('/api/reviewer/papers/1')).body.paper.can_review, false);
  f.db
    .prepare("UPDATE ReviewAssignment SET recommendation=NULL WHERE reviewer_username='r1'")
    .run();
  assert.equal(
    (
      await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
        recommendation: 'Accept',
      })
    ).status,
    403,
  );
});
test('final decision locks recommendations even before the deadline and keeps other reviews private', async (t) => {
  const f = await fixture(t);
  saveRecommendation(f.db, 1, 'r1', 'Accept', () => deadline - 1);
  f.db
    .prepare('INSERT INTO PublicationDecision (paper_id,final_decision,decided_by) VALUES (?,?,?)')
    .run(1, 'Do Not Publish', 'chair');
  const user = f.client();
  await user.login('r1');
  const result = await user.request('/api/reviewer/papers/1');
  assert.equal(result.body.paper.can_review, false);
  assert.match(result.body.paper.lock_reason, /final decision/);
  assert.equal(
    (
      await user.request('/api/reviewer/papers/1/recommendation', 'PUT', {
        recommendation: 'Neutral',
      })
    ).status,
    403,
  );
  assert.equal(result.body.paper.recommendation, 'Accept');
  assert.equal(JSON.stringify(result.body).includes('Reject'), false);
});
