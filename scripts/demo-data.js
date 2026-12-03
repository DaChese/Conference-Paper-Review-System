/*
 * Purpose: build the demo accounts and sample paper situations.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { generatePassword, hashPassword } from '../src/services/passwords.js';
import { createConference } from '../src/services/conferences.js';
import { savePaper } from '../src/services/papers.js';
import { assignReviewers, decidePaper, readChairPaper } from '../src/services/chair.js';
import { saveRecommendation } from '../src/services/reviews.js';

export async function createDemo(root, now = Date.now()) {
  mkdirSync(root, { recursive: true });
  // Always create a fresh run; never delete or reset an existing demonstration.
  const directory = mkdtempSync(path.join(root, 'run-'));
  const uploads = path.join(directory, 'uploads');
  const db = openDatabase(path.join(directory, 'conference.sqlite'));
  const password = generatePassword(),
    hash = await hashPassword(password);
  const iso = (days) => new Date(now + days * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const accounts = [
    ['demo.admin', 'Administrator', 'System', 'Administrator'],
    ['demo.author', 'Author', 'Riley', 'Diaz'],
    ['demo.coauthor', 'Author', 'Alex', 'Kim'],
    ['demo.jordan', 'Reviewer', 'Jordan', 'Lee'],
    ['demo.casey', 'Reviewer', 'Casey', 'Patel'],
    ['demo.morgan', 'Reviewer', 'Morgan', 'Chen'],
  ];
  try {
    migrate(db);
    db.transaction(() => {
      for (const [username, role, first, last] of accounts) {
        db.prepare('INSERT INTO Account VALUES (?,?,?,?,?)').run(
          username,
          hash,
          first,
          last,
          `${username}@example.test`,
        );
        db.prepare('INSERT INTO AccountRole VALUES (?,?)').run(username, role);
      }
    })();
    const common = {
      city: 'Dearborn',
      state: 'MI',
      country: 'USA',
      start_date: iso(45).slice(0, 10),
      end_date: iso(46).slice(0, 10),
      first_name: 'Demo',
      last_name: 'Chair',
      email: 'chair@example.test',
      professional_title: 'Professor',
      affiliation: 'Demo University',
    };
    const open = await createConference(db, {
      ...common,
      conference_name: 'Desktop Demo Workshop',
      submission_deadline: iso(14),
      review_deadline: iso(30),
    });
    const closed = await createConference(db, {
      ...common,
      last_name: 'Closed',
      conference_name: 'Closed Deadline Workshop',
      submission_deadline: iso(-3),
      review_deadline: iso(-1),
    });
    // Demo-only accounts use one generated run password for convenient role switching.
    for (const chair of [open, closed]) {
      db.prepare('UPDATE Account SET password_hash=? WHERE username=?').run(hash, chair.username);
      accounts.push([chair.username, 'Program Chair', 'Demo', chair === open ? 'Chair' : 'Closed']);
    }
    const pdf = await PDFDocument.create(),
      font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage();
    page.drawText('Conference Paper Review System - demonstration PDF', {
      x: 45,
      y: 750,
      size: 16,
      font,
    });
    page.drawText('Sample paper for the desktop submission and review walkthrough.', {
      x: 45,
      y: 710,
      size: 12,
      font,
    });
    const buffer = Buffer.from(await pdf.save());
    writeFileSync(path.join(directory, 'sample-paper.pdf'), buffer);
    const file = { originalname: 'sample-paper.pdf', buffer, size: buffer.length },
      reviewers = ['demo.jordan', 'demo.casey', 'demo.morgan'];
    const scenarios = [
      ['Unassigned paper', [], null],
      ['Waiting for reviews', ['Accept', null, null], null],
      ['Unanimous acceptance', ['Accept', 'Accept', 'Accept'], null],
      ['Mixed negative recommendations', ['Accept', 'Neutral', 'Reject'], null],
      ['Complete but Pending', ['Accept', 'Accept', 'Neutral'], null],
      ['Chair override recorded', ['Accept', 'Accept', 'Accept'], 'Do Not Publish'],
    ];
    const results = [];
    for (const [title, reviews, decision] of scenarios) {
      const p = await savePaper(
        db,
        'demo.author',
        {
          conference_id: String(open.conference_id),
          paper_title: title,
          coauthors: 'demo.coauthor',
        },
        file,
        { uploadDirectory: uploads, now: () => now },
      );
      if (reviews.length) {
        assignReviewers(db, p.paper_id, open.username, reviewers, () => now);
        for (let i = 0; i < 3; i++)
          if (reviews[i]) saveRecommendation(db, p.paper_id, reviewers[i], reviews[i], () => now);
      }
      if (decision) decidePaper(db, p.paper_id, open.username, decision, () => now);
      const state = readChairPaper(db, p.paper_id, open.username, now);
      results.push({
        id: p.paper_id,
        title,
        system: state.system_recommendation.value,
        final: state.final_decision,
      });
    }
    const expired = await savePaper(
      db,
      'demo.author',
      {
        conference_id: String(closed.conference_id),
        paper_title: 'Deadline has passed',
        coauthors: 'demo.coauthor',
      },
      file,
      { uploadDirectory: uploads, now: () => now - 4 * 86400000 },
    );
    assignReviewers(db, expired.paper_id, closed.username, reviewers, () => now - 4 * 86400000);
    results.push({
      id: expired.paper_id,
      title: expired.paper_title,
      system: 'Pending',
      final: null,
    });
    const manifest = {
      created_at: new Date(now).toISOString(),
      directory,
      accounts: accounts.map(([username, role]) => ({ username, role })),
      papers: results,
    };
    writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
    writeFileSync(
      path.join(directory, 'credentials.txt'),
      `LOCAL DEMONSTRATION ACCOUNTS ONLY\nGenerated password for this run: ${password}\n\n${accounts.map(([u, r]) => `${r}: ${u}`).join('\n')}\n`,
      { mode: 0o600 },
    );
    return manifest;
  } finally {
    db.close();
  }
}
