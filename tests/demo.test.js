/*
 * Purpose: check that the demo creates the expected cases without overwriting data.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDemo } from '../scripts/demo-data.js';
import { openDatabase } from '../src/db/connection.js';
import { readChairPaper } from '../src/services/chair.js';
import { readPaper } from '../src/services/papers.js';
import { readAssignedPaper } from '../src/services/reviews.js';
import { verifyPassword } from '../src/services/passwords.js';
test('demo setup is repeatable without overwrites and includes every prepared outcome and private PDF', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'demo-test-')),
    now = Date.parse('2030-02-10T15:00:00Z');
  try {
    const first = await createDemo(root, now);
    const before = readFileSync(path.join(first.directory, 'conference.sqlite'));
    const second = await createDemo(root, now);
    assert.notEqual(first.directory, second.directory);
    assert.deepEqual(readFileSync(path.join(first.directory, 'conference.sqlite')), before);
    const db = openDatabase(path.join(first.directory, 'conference.sqlite'));
    try {
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(db.pragma('foreign_key_check'), []);
      assert.equal(first.accounts.length, 8);
      assert.equal(first.papers.length, 7);
      assert.deepEqual(
        first.papers.map((p) => p.system),
        ['Pending', 'Pending', 'Publish', 'Do Not Publish', 'Pending', 'Publish', 'Pending'],
      );
      const credentials = readFileSync(path.join(first.directory, 'credentials.txt'), 'utf8');
      const password = /Generated password for this run: (.+)/.exec(credentials)[1];
      for (const a of db.prepare('SELECT password_hash FROM Account').all())
        assert.equal(await verifyPassword(password, a.password_hash), true);
      for (const p of db.prepare('SELECT paper_file FROM Paper').all())
        assert.equal(existsSync(path.join(first.directory, 'uploads', p.paper_file)), true);
      assert.equal(readPaper(db, 6, 'demo.author', now).status, 'Do Not Publish');
      assert.equal(readPaper(db, 7, 'demo.author', now).can_edit, false);
      assert.equal(readAssignedPaper(db, 7, 'demo.jordan', now).can_review, false);
      assert.equal(readChairPaper(db, 5, 'chair.demo.chair', now).can_decide, true);
      assert.equal(readChairPaper(db, 2, 'chair.demo.chair', now).can_decide, false);
    } finally {
      db.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
