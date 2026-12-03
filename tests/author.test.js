/*
 * Purpose: check paper submissions, edits, downloads, and Author access.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/passwords.js';
import { createConference } from '../src/services/conferences.js';
import { savePaper, readPaper, MAX_PDF_BYTES } from '../src/services/papers.js';

const password = 'Author-test-password!';
const hash = await hashPassword(password);
const document = await PDFDocument.create();
document.addPage();
const bytes = Buffer.from(await document.save());
const pdf = { originalname: 'paper.pdf', buffer: bytes, size: bytes.length };
const conferenceData = {
  conference_name: 'Author Test Conference',
  city: 'Dearborn',
  state: 'MI',
  country: 'USA',
  start_date: '2027-06-01',
  end_date: '2027-06-02',
  submission_deadline: '2027-04-01T17:00:00Z',
  review_deadline: '2027-05-01T17:00:00Z',
  first_name: 'Test',
  last_name: 'Chair',
  email: 'chair@example.test',
  professional_title: 'Professor',
  affiliation: 'University',
};
const deadline = Date.parse(conferenceData.submission_deadline);

async function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'cis425-author-'));
  const filename = path.join(directory, 'domain.sqlite');
  const db = openDatabase(filename);
  migrate(db);
  for (const [name, role] of [
    ['alice', 'Author'],
    ['bob', 'Author'],
    ['outsider', 'Author'],
    ['reviewer', 'Reviewer'],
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
  const chair = await createConference(db, conferenceData);
  let time = deadline - 1000;
  const options = { uploadDirectory: path.join(directory, 'uploads'), now: () => time };
  const input = {
    conference_id: String(chair.conference_id),
    paper_title: 'Test paper',
    coauthors: 'bob',
  };
  const server = createApp(db, options).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const files = () => {
    try {
      return readdirSync(options.uploadDirectory);
    } catch {
      return [];
    }
  };
  const client = () => ({
    cookie: '',
    csrf: '',
    async request(url, method = 'GET', data, token = this.csrf) {
      const response = await fetch(base + url, {
        method,
        redirect: 'manual',
        headers: {
          Cookie: this.cookie,
          'X-CSRF-Token': token,
          ...(data instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        },
        body:
          data === undefined ? undefined : data instanceof FormData ? data : JSON.stringify(data),
      });
      if (response.headers.get('set-cookie'))
        this.cookie = response.headers.get('set-cookie').split(';')[0];
      const body = response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : Buffer.from(await response.arrayBuffer());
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
    db,
    filename,
    chair,
    input,
    options,
    files,
    client,
    setTime: (value) => {
      time = value;
    },
  };
}
function form(input, file = pdf) {
  const data = new FormData();
  for (const [key, value] of Object.entries(input)) data.append(key, value);
  if (file)
    data.append('paper', new Blob([file.buffer], { type: 'application/pdf' }), file.originalname);
  return data;
}

test('Author HTTP submission, list, detail and private download support multiple papers', async (t) => {
  const f = await fixture(t),
    alice = f.client();
  await alice.login('alice');
  assert.equal((await alice.request('/author')).status, 200);
  assert.equal((await alice.request('/pages/author.html')).status, 404);
  for (let n = 0; n < 2; n++) {
    const result = await alice.request('/api/author/papers', 'POST', form(f.input));
    assert.equal(result.status, 201);
    assert.equal(result.body.paper.status, 'Under Review');
    assert.equal(result.body.paper.authors.length, 2);
    const download = await alice.request(`/api/author/papers/${result.body.paper.paper_id}/file`);
    assert.equal(download.status, 200);
    assert.deepEqual(download.body, bytes);
    assert.match(download.response.headers.get('content-disposition'), /attachment/);
    assert.equal(download.response.headers.get('cache-control'), 'no-store');
  }
  const result = await alice.request('/api/author/papers');
  assert.equal(result.body.papers.length, 2);
  assert.equal(JSON.stringify(result.body).includes('paper_file'), false);
  assert.equal(f.files().length, 2);
});

test('co-authors can view but cannot edit; strangers and other roles cannot access papers', async (t) => {
  const f = await fixture(t);
  const paper = await savePaper(f.db, 'alice', f.input, pdf, f.options);
  for (const name of ['bob', 'outsider', 'reviewer', 'admin']) {
    const user = f.client();
    await user.login(name);
    const expected = name === 'bob' ? 200 : name === 'outsider' ? 404 : 403;
    assert.equal((await user.request(`/api/author/papers/${paper.paper_id}`)).status, expected);
    assert.equal(
      (await user.request(`/api/author/papers/${paper.paper_id}/file`)).status,
      expected,
    );
    assert.equal(
      (await user.request(`/api/author/papers/${paper.paper_id}`, 'PUT', form(f.input, null)))
        .status,
      name === 'outsider' ? 404 : 403,
    );
  }
  const guest = f.client();
  assert.equal((await guest.request('/api/author/papers')).status, 401);
  assert.equal((await guest.request('/author')).status, 302);
  const alice = f.client();
  await alice.login('alice');
  assert.equal(
    (await alice.request('/api/author/papers', 'POST', form(f.input), 'bad')).status,
    403,
  );
  assert.equal((await alice.request('/uploads/' + f.files()[0])).status, 404);
});

test('edits preserve ID and file unless replaced, replace coauthors, and prohibit conference transfer', async (t) => {
  const f = await fixture(t);
  const created = await savePaper(f.db, 'alice', f.input, pdf, f.options);
  const original = f.files()[0];
  let changed = await savePaper(
    f.db,
    'alice',
    { ...f.input, paper_title: 'Edited title', coauthors: 'outsider' },
    undefined,
    f.options,
    created.paper_id,
  );
  assert.equal(changed.paper_id, created.paper_id);
  assert.equal(changed.paper_title, 'Edited title');
  assert.deepEqual(
    changed.authors.map((a) => a.username),
    ['alice', 'outsider'],
  );
  assert.deepEqual(f.files(), [original]);
  assert.throws(() => readPaper(f.db, created.paper_id, 'bob'), /not found/);
  changed = await savePaper(
    f.db,
    'alice',
    { ...f.input, coauthors: '' },
    { ...pdf, originalname: 'replacement.pdf' },
    f.options,
    created.paper_id,
  );
  assert.equal(changed.original_filename, 'replacement.pdf');
  assert.equal(f.files().length, 1);
  assert.notEqual(f.files()[0], original);
  assert.deepEqual(readFileSync(path.join(f.options.uploadDirectory, f.files()[0])), bytes);
  await assert.rejects(
    savePaper(
      f.db,
      'alice',
      { ...f.input, conference_id: '999' },
      undefined,
      f.options,
      created.paper_id,
    ),
    (e) => Boolean(e.fields?.conference_id),
  );
});

test('submission and edit deadlines are enforced at the exact boundary on the server', async (t) => {
  const f = await fixture(t),
    alice = f.client();
  await alice.login('alice');
  const created = await alice.request('/api/author/papers', 'POST', form(f.input));
  assert.equal(created.status, 201);
  f.setTime(deadline);
  assert.equal((await alice.request('/api/author/conferences')).body.conferences[0].open, false);
  assert.equal(
    (await alice.request(`/api/author/papers/${created.body.paper.paper_id}`)).body.paper.can_edit,
    false,
  );
  assert.equal((await alice.request('/api/author/papers', 'POST', form(f.input))).status, 403);
  assert.equal(
    (await alice.request(`/api/author/papers/${created.body.paper.paper_id}`, 'PUT', form(f.input)))
      .status,
    403,
  );
  assert.equal(f.files().length, 1);
});

test('invalid fields, coauthors, PDFs and oversized uploads leave no records or files', async (t) => {
  const f = await fixture(t),
    alice = f.client();
  await alice.login('alice');
  for (const [input, file] of [
    [{ ...f.input, paper_title: ' ' }, pdf],
    [{ ...f.input, coauthors: 'missing' }, pdf],
    [{ ...f.input, coauthors: 'reviewer' }, pdf],
    [{ ...f.input, coauthors: 'alice' }, pdf],
    [{ ...f.input, coauthors: 'bob,bob' }, pdf],
    [{ ...f.input, conference_id: '999' }, pdf],
    [f.input, null],
    [f.input, { ...pdf, originalname: 'paper.txt' }],
    [f.input, { ...pdf, buffer: Buffer.from('not a pdf') }],
    [f.input, { ...pdf, buffer: Buffer.from('%PDF-1.7 broken file') }],
    [f.input, { ...pdf, buffer: Buffer.alloc(MAX_PDF_BYTES + 1) }],
  ]) {
    const result = await alice.request('/api/author/papers', 'POST', form(input, file));
    assert.equal(result.status, 400);
    assert.ok(result.body.fields);
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM Paper').get().n, 0);
  assert.equal(f.files().length, 0);
});

test('failed author linking rolls back submission and replacement, preserving previous file and links', async (t) => {
  const f = await fixture(t);
  const existing = await savePaper(f.db, 'alice', f.input, pdf, f.options);
  const original = f.files()[0];
  f.db.exec(
    "CREATE TRIGGER fail_link BEFORE INSERT ON PaperAuthor WHEN NEW.author_kind='Co-author' BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  await assert.rejects(savePaper(f.db, 'alice', f.input, pdf, f.options), /test failure/);
  await assert.rejects(
    savePaper(
      f.db,
      'alice',
      { ...f.input, paper_title: 'Must roll back' },
      pdf,
      f.options,
      existing.paper_id,
    ),
    /test failure/,
  );
  assert.deepEqual(f.files(), [original]);
  assert.equal(readPaper(f.db, existing.paper_id, 'alice').paper_title, 'Test paper');
  assert.equal(f.db.prepare('SELECT count(*) n FROM Paper').get().n, 1);
  assert.equal(readPaper(f.db, existing.paper_id, 'alice').authors.length, 2);
});

test('author status stays Under Review after three Accept reviews and follows only a final decision', async (t) => {
  const f = await fixture(t);
  const p = await savePaper(f.db, 'alice', f.input, pdf, f.options);
  for (const name of ['reviewer', 'r2', 'r3']) {
    if (name !== 'reviewer') {
      f.db
        .prepare('INSERT INTO Account VALUES (?,?,?,?,?)')
        .run(name, hash, name, 'Test', `${name}@example.test`);
      f.db.prepare('INSERT INTO AccountRole VALUES (?,?)').run(name, 'Reviewer');
    }
    f.db.prepare('INSERT INTO ReviewAssignment VALUES (?,?,?)').run(p.paper_id, name, 'Accept');
  }
  assert.equal(readPaper(f.db, p.paper_id, 'alice').status, 'Under Review');
  f.db
    .prepare('INSERT INTO PublicationDecision (paper_id,final_decision,decided_by) VALUES (?,?,?)')
    .run(p.paper_id, 'Do Not Publish', f.chair.username);
  assert.equal(readPaper(f.db, p.paper_id, 'alice').status, 'Do Not Publish');
  const restored = openDatabase(f.filename);
  try {
    assert.equal(readPaper(restored, p.paper_id, 'alice').status, 'Do Not Publish');
    assert.equal(restored.prepare('SELECT paper_id FROM Paper').get().paper_id, p.paper_id);
  } finally {
    restored.close();
  }
  assert.deepEqual(readFileSync(path.join(f.options.uploadDirectory, f.files()[0])), bytes);
});
