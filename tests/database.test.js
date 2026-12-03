/*
 * Purpose: check the schema, constraints, migrations, and saved records.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scryptSync } from 'node:crypto';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { createReviewerAssignments } from '../src/db/assignments.js';
import { createApp } from '../src/app.js';

function temporaryDirectory(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'cis425-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

// Synthetic fixtures only; these accounts are never inserted into the app database.
const testHash = `scrypt:test-salt:${scryptSync('test-only-password', 'test-salt', 64).toString('hex')}`;
function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  migrate(db);
  const account = db.prepare('INSERT INTO Account VALUES (?, ?, ?, ?, ?)');
  const role = db.prepare('INSERT INTO AccountRole VALUES (?, ?)');
  for (const [name, roleName] of [
    ['chair', 'Program Chair'],
    ['chair2', 'Program Chair'],
    ['author', 'Author'],
    ['coauthor', 'Author'],
    ['r1', 'Reviewer'],
    ['r2', 'Reviewer'],
    ['r3', 'Reviewer'],
    ['r4', 'Reviewer'],
  ]) {
    account.run(name, testHash, name, 'Test', `${name}@example.test`);
    role.run(name, roleName);
  }
  db.exec(`INSERT INTO ChairProfile VALUES ('chair', 'Professor', 'Test University'),
    ('chair2', 'Professor', 'Test University');
    INSERT INTO Conference VALUES (1, 'Test conference', 'Dearborn', 'MI', 'USA',
    '2099-06-01', '2099-06-02', '2099-04-01T23:59:59Z', '2099-05-01T23:59:59Z', 'chair');
    INSERT INTO Conference SELECT 2, 'Second conference', city, state, country,
    start_date, end_date, submission_deadline, review_deadline, 'chair2' FROM Conference WHERE conference_id = 1;
    INSERT INTO Paper (paper_id, conference_id, paper_title, paper_file, original_filename, file_size_bytes)
    VALUES (1, 1, 'Test paper', 'random-storage-key.pdf', 'paper.pdf', 1024);
    INSERT INTO PaperAuthor VALUES (1, 'author', 'Submitting Author'), (1, 'coauthor', 'Co-author');`);
  return db;
}

function completedReviews(db) {
  createReviewerAssignments(db, 1, ['r1', 'r2', 'r3']);
  db.exec("UPDATE ReviewAssignment SET recommendation = 'Accept'");
}

test('fresh database has eight domain tables, migration metadata, enabled foreign keys, and passes integrity checks', (t) => {
  const db = fixture(t);
  assert.deepEqual(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name),
    [
      'Account',
      'AccountRole',
      'ChairProfile',
      'Conference',
      'Paper',
      'PaperAuthor',
      'PublicationDecision',
      'ReviewAssignment',
      '_Migration',
    ],
  );
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  assert.equal(
    db
      .prepare('PRAGMA table_info(Account)')
      .all()
      .some((row) => row.name === 'password'),
    false,
  );
});

test('migration is repeatable without losing existing records', (t) => {
  const db = fixture(t);
  assert.deepEqual(migrate(db), []);
  assert.equal(db.prepare('SELECT count(*) AS count FROM Paper').get().count, 1);
  assert.equal(db.prepare('SELECT count(*) AS count FROM _Migration').get().count, 1);
});

test('failed migration rolls back schema, data, and migration metadata', (t) => {
  const directory = temporaryDirectory(t);
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  writeFileSync(
    path.join(directory, '001_broken.sql'),
    'CREATE TABLE Broken (id INTEGER); INSERT INTO Missing VALUES (1);',
  );
  assert.throws(() => migrate(db, directory), /no such table/);
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type = 'table'").get().count,
    0,
  );
});

test('modified and missing applied migrations are rejected', (t) => {
  const directory = temporaryDirectory(t);
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const file = path.join(directory, '001_initial.sql');
  copyFileSync(new URL('../src/db/migrations/001_initial.sql', import.meta.url), file);
  migrate(db, directory);
  writeFileSync(file, '-- modified migration');
  assert.throws(() => migrate(db, directory), /was modified/);
  rmSync(file);
  assert.throws(() => migrate(db, directory), /is missing/);
});

test('database records persist when the connection is reopened', (t) => {
  const directory = temporaryDirectory(t);
  const filename = path.join(directory, 'persistence.sqlite');
  const first = openDatabase(filename);
  migrate(first);
  first
    .prepare('INSERT INTO Account VALUES (?, ?, ?, ?, ?)')
    .run('saved', testHash, 'Saved', 'User', 'saved@example.test');
  first.close();
  const second = openDatabase(filename);
  try {
    assert.deepEqual(migrate(second), []);
    assert.equal(
      second.prepare('SELECT first_name FROM Account WHERE username = ?').get('saved').first_name,
      'Saved',
    );
    assert.equal(second.pragma('foreign_keys', { simple: true }), 1);
  } finally {
    second.close();
  }
});

test('foreign keys reject missing accounts and conferences and protect referenced records', (t) => {
  const db = fixture(t);
  assert.throws(
    () => db.exec("INSERT INTO AccountRole VALUES ('missing', 'Author')"),
    /FOREIGN KEY/,
  );
  assert.throws(() => db.exec('UPDATE Paper SET conference_id = 999'), /cannot change conferences/);
  assert.throws(
    () =>
      db.exec(
        "INSERT INTO Paper (conference_id, paper_title, paper_file, original_filename, file_size_bytes) VALUES (999, 'Title', 'new-key.pdf', 'new.pdf', 20)",
      ),
    /FOREIGN KEY/,
  );
  assert.throws(() => db.exec("DELETE FROM Account WHERE username = 'author'"), /FOREIGN KEY/);
  assert.throws(() => db.exec('DELETE FROM Conference WHERE conference_id = 1'), /FOREIGN KEY/);
});

test('roles, primary keys, required values, and password hash column constraints reject invalid data', (t) => {
  const db = fixture(t);
  for (const sql of [
    "INSERT INTO AccountRole VALUES ('author', 'Unknown')",
    "INSERT INTO AccountRole VALUES ('author', 'Author')",
    "UPDATE Account SET first_name = ''",
    "UPDATE Account SET password_hash = 'plaintext'",
    'UPDATE Account SET password_hash = NULL',
  ]) {
    assert.throws(() => db.exec(sql));
  }
  db.exec("INSERT INTO AccountRole VALUES ('author', 'Reviewer')");
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM AccountRole WHERE username = 'author'").get().count,
    2,
  );
});

test('conference validates dates, UTC deadlines, and chronological order', (t) => {
  const db = fixture(t);
  for (const sql of [
    "UPDATE Conference SET start_date = '2099-02-30'",
    "UPDATE Conference SET start_date = 'not-a-date'",
    "UPDATE Conference SET end_date = '2098-01-01'",
    'UPDATE Conference SET review_deadline = submission_deadline',
    "UPDATE Conference SET review_deadline = '2099-05-01'",
    "UPDATE Conference SET review_deadline = '2099-02-30T23:59:59Z'",
  ]) {
    assert.throws(() => db.exec(sql), /CHECK/);
  }
});

test('paper validates PDF filename and 10 MiB limit, while conference remains fixed', (t) => {
  const db = fixture(t);
  for (const size of [0, -1, 10485761])
    assert.throws(() => db.prepare('UPDATE Paper SET file_size_bytes = ?').run(size), /CHECK/);
  db.exec("UPDATE Paper SET file_size_bytes = 10485760, original_filename = 'PAPER.PDF'");
  assert.throws(() => db.exec("UPDATE Paper SET original_filename = 'paper.exe'"), /CHECK/);
  assert.throws(() => db.exec('UPDATE Paper SET conference_id = 2'), /cannot change conferences/);
});

test('author links are distinct, have a valid role and at most one submitter', (t) => {
  const db = fixture(t);
  assert.throws(
    () => db.exec("INSERT INTO PaperAuthor VALUES (1, 'author', 'Co-author')"),
    /UNIQUE/,
  );
  assert.throws(
    () =>
      db.exec(
        "UPDATE PaperAuthor SET author_kind = 'Submitting Author' WHERE username = 'coauthor'",
      ),
    /UNIQUE/,
  );
  assert.throws(
    () => db.exec("INSERT INTO PaperAuthor VALUES (1, 'r1', 'Co-author')"),
    /Author role/,
  );
  assert.throws(
    () => db.exec("DELETE FROM AccountRole WHERE username = 'author'"),
    /Role is in use/,
  );
});

test('assignment transaction saves exactly three distinct, initially unanswered reviewers', (t) => {
  const db = fixture(t);
  createReviewerAssignments(db, 1, ['r1', 'r2', 'r3']);
  assert.equal(
    db.prepare('SELECT count(*) AS count FROM ReviewAssignment WHERE recommendation IS NULL').get()
      .count,
    3,
  );
  assert.throws(() => createReviewerAssignments(db, 1, ['r1', 'r2', 'r4']), /already has/);
  assert.throws(() => db.exec("INSERT INTO ReviewAssignment VALUES (1, 'r4', NULL)"), /only three/);
});

test('invalid assignment count, duplicate reviewers, or invalid third reviewer leave no partial rows', (t) => {
  const db = fixture(t);
  for (const reviewers of [
    [],
    ['r1', 'r2'],
    ['r1', 'r2', 'r3', 'r4'],
    ['r1', 'r1', 'r2'],
    ['r1', 'r2', 'author'],
    ['r1', 'r2', 'missing'],
  ]) {
    assert.throws(() => createReviewerAssignments(db, 1, reviewers));
    assert.equal(db.prepare('SELECT count(*) AS count FROM ReviewAssignment').get().count, 0);
  }
  assert.throws(() => createReviewerAssignments(db, 999, ['r1', 'r2', 'r3']), /FOREIGN KEY/);
});

test('recommendation choices are constrained and reviewer roles cannot be removed while in use', (t) => {
  const db = fixture(t);
  completedReviews(db);
  assert.throws(() => db.exec("UPDATE ReviewAssignment SET recommendation = 'Maybe'"), /CHECK/);
  assert.throws(() => db.exec("DELETE FROM AccountRole WHERE username = 'r1'"), /Role is in use/);
  assert.throws(
    () => db.exec("UPDATE AccountRole SET role_name = 'Author' WHERE username = 'r1'"),
    /Role is in use/,
  );
});

test('final decision requires all three responses, not just three assignments', (t) => {
  const db = fixture(t);
  const decide = () =>
    db.exec(
      "INSERT INTO PublicationDecision (paper_id, final_decision, decided_by) VALUES (1, 'Publish', 'chair')",
    );
  assert.throws(decide, /three completed/);
  createReviewerAssignments(db, 1, ['r1', 'r2', 'r3']);
  assert.throws(decide, /three completed/);
  db.exec("UPDATE ReviewAssignment SET recommendation = 'Accept' WHERE reviewer_username != 'r3'");
  assert.throws(decide, /three completed/);
  db.exec("UPDATE ReviewAssignment SET recommendation = 'Neutral' WHERE reviewer_username = 'r3'");
  decide();
  assert.equal(
    db.prepare('SELECT final_decision FROM PublicationDecision').get().final_decision,
    'Publish',
  );
});

test('only the conference chair can own a decision and Pending cannot be a final decision', (t) => {
  const db = fixture(t);
  completedReviews(db);
  assert.throws(
    () =>
      db.exec(
        "INSERT INTO PublicationDecision (paper_id, final_decision, decided_by) VALUES (1, 'Publish', 'chair2')",
      ),
    /conference chair/,
  );
  assert.throws(
    () =>
      db.exec(
        "INSERT INTO PublicationDecision (paper_id, final_decision, decided_by) VALUES (1, 'Pending', 'chair')",
      ),
    /CHECK/,
  );
});

test('chair override leaves original reviews intact and locks updates, deletion, and replacement', (t) => {
  const db = fixture(t);
  completedReviews(db);
  const before = db.prepare('SELECT * FROM ReviewAssignment ORDER BY reviewer_username').all();
  db.exec(
    "INSERT INTO PublicationDecision (paper_id, final_decision, decided_by) VALUES (1, 'Do Not Publish', 'chair')",
  );
  assert.deepEqual(
    db.prepare('SELECT * FROM ReviewAssignment ORDER BY reviewer_username').all(),
    before,
  );
  assert.throws(() => db.exec("UPDATE ReviewAssignment SET recommendation = 'Reject'"), /locked/);
  assert.throws(() => db.exec('DELETE FROM ReviewAssignment'), /locked/);
  assert.throws(() =>
    db.exec("INSERT OR REPLACE INTO ReviewAssignment VALUES (1, 'r1', 'Reject')"),
  );
  assert.throws(() => db.exec('DELETE FROM PublicationDecision'), /cannot be deleted/);
  assert.throws(
    () =>
      db.exec(
        "INSERT OR REPLACE INTO PublicationDecision (paper_id, final_decision, decided_by) VALUES (1, 'Publish', 'chair')",
      ),
    /cannot be deleted/,
  );
});

test('health endpoint connects to the migrated database without exposing application workflows', async (t) => {
  const db = fixture(t);
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${base}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok', database: 'connected' });
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/api/papers`)).status, 404);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
