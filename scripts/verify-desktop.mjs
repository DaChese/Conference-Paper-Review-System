/*
 * Purpose: check the four-role workflow through the desktop browser.
 */

import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/passwords.js';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';
const output = path.resolve(process.env.DESKTOP_TEST_OUTPUT || 'tmp/desktop-verification');
mkdirSync(output, { recursive: true });
const directory = mkdtempSync(path.join(os.tmpdir(), 'phase5-desktop-'));
const db = openDatabase(':memory:');
migrate(db);
const password = 'End-to-end-test-password!',
  hash = await hashPassword(password);
for (const [name, role] of [
  ['admin', 'Administrator'],
  ['author', 'Author'],
  ['jordan', 'Reviewer'],
  ['casey', 'Reviewer'],
  ['morgan', 'Reviewer'],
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
const server = createApp(db, {
  uploadDirectory: directory,
  now: () => Date.parse('2027-03-01T12:00:00Z'),
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  async function login(name, pass = password, url = '/reviewer') {
    await page.goto(base);
    await page.locator('#username').fill(name);
    await page.locator('#password').fill(pass);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(base + url);
  }
  async function logout() {
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.waitForURL(base + '/');
  }
  await login('admin', password, '/admin');
  const values = {
    conference_name: 'Information Systems Workshop',
    city: 'Dearborn',
    state: 'MI',
    country: 'USA',
    start_date: '2027-06-01',
    end_date: '2027-06-02',
    submission_deadline: '2027-04-01T17:00',
    review_deadline: '2027-05-01T17:00',
    first_name: 'Riley',
    last_name: 'Diaz',
    email: 'chair@example.test',
    professional_title: 'Professor',
    affiliation: 'Test University',
  };
  for (const [key, value] of Object.entries(values)) await page.locator('#' + key).fill(value);
  await page.getByRole('button', { name: 'Create conference and chair credentials' }).click();
  await page.getByRole('heading', { name: 'Conference created', exact: true }).waitFor();
  const chairName = await page.locator('#chair-username').textContent(),
    chairPassword = await page.locator('#chair-password').textContent();
  await logout();
  await login('author', password, '/author');
  await page.getByRole('link', { name: 'New submission', exact: true }).click();
  await page.locator('#conference_id').selectOption({ label: 'Information Systems Workshop' });
  await page.locator('#paper_title').fill('Accessible Conference Search');
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page.locator('#paper').setInputFiles({
    name: 'conference-search.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page.getByRole('button', { name: 'Submit paper' }).click();
  await page.getByRole('heading', { name: 'Submission received' }).waitFor();
  await logout();
  await login(chairName, chairPassword, '/chair');
  await page.getByRole('link', { name: 'Manage paper' }).click();
  await page.locator('#assignment-form').waitFor();
  assert.equal(await page.locator('#decision-form').isVisible(), false);
  await page.locator('#reviewer-1').selectOption('jordan');
  await page.locator('#reviewer-2').selectOption('jordan');
  await page.locator('#reviewer-3').selectOption('morgan');
  await page.getByRole('button', { name: 'Save assignments' }).click();
  await page.getByText('Choose exactly three distinct reviewers.', { exact: true }).waitFor();
  await page.locator('#reviewer-2').selectOption('casey');
  await page.getByRole('button', { name: 'Save assignments' }).click();
  await page.getByText('Three reviewers assigned to P-0001.', { exact: true }).waitFor();
  await logout();
  for (const name of ['jordan', 'casey', 'morgan']) {
    await login(name);
    await page.getByRole('link', { name: 'Review paper', exact: true }).click();
    await page.getByRole('radio', { name: 'Accept', exact: true }).check();
    await page.getByRole('button', { name: 'Save recommendation' }).click();
    await page.getByText('Recommendation saved for P-0001: Accept.', { exact: true }).waitFor();
    await logout();
  }
  await login('author', password, '/author');
  await page.getByText('Under Review', { exact: true }).waitFor();
  await logout();
  await login(chairName, chairPassword, '/chair');
  await page.getByRole('link', { name: 'Manage paper' }).click();
  await page.getByText('System recommendation: Publish', { exact: true }).waitFor();
  await page.getByText('3 of 3 reviews received', { exact: true }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download conference-search.pdf' }).click();
  assert.equal((await download).suggestedFilename(), 'conference-search.pdf');
  await page.screenshot({ path: path.join(output, 'chair-progress.png'), fullPage: true });
  await page.getByRole('radio', { name: 'Do Not Publish', exact: true }).check();
  await page.getByRole('button', { name: 'Record final decision' }).click();
  await page
    .getByText('Final decision recorded for P-0001: Do Not Publish.', { exact: true })
    .waitFor();
  await page.screenshot({ path: path.join(output, 'chair-decision.png'), fullPage: true });
  assert.equal(await page.locator('#decision-form').isVisible(), false);
  await logout();
  await login('author', password, '/author');
  await page.getByText('Do Not Publish', { exact: true }).waitFor();
  await logout();
  await login('jordan');
  await page.getByRole('link', { name: 'View paper', exact: true }).click();
  await page
    .getByText('A final decision has been recorded. Your recommendation is locked.', {
      exact: true,
    })
    .waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Accept', exact: true }).isChecked(), true);
  assert.deepEqual(
    db
      .prepare('SELECT recommendation FROM ReviewAssignment')
      .all()
      .map((r) => r.recommendation),
    ['Accept', 'Accept', 'Accept'],
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS: desktop four-role flow: admin conference/Chair creation, Author PDF submission, Chair duplicate rejection and three assignments, three Reviewer responses, Author Under Review before decision, Chair override, Author outcome, locked unchanged reviews; no page errors.',
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
