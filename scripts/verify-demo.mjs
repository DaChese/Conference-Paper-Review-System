/*
 * Purpose: check the prepared demo through its actual server.
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../', import.meta.url));
const { directory } = JSON.parse(readFileSync(path.join(root, 'data', 'demo-latest.json'), 'utf8'));
const password = /Generated password for this run: (.+)/.exec(
  readFileSync(path.join(directory, 'credentials.txt'), 'utf8'),
)[1];
const probe = createServer();
await new Promise((r) => probe.listen(0, '127.0.0.1', r));
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const child = spawn(process.execPath, ['scripts/demo-start.js'], {
  cwd: root,
  env: { ...process.env, DEMO_PORT: String(port) },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let browser;
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Demo server startup timed out')), 15000);
    let log = '';
    child.stdout.on('data', (b) => {
      log += b.toString();
      if (log.includes('Conference Paper Review System:')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Demo server exited: ${code}`));
    });
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const base = `http://127.0.0.1:${port}`,
    output = path.resolve(
      process.env.DESKTOP_TEST_OUTPUT || path.join(root, 'tmp', 'desktop-verification'),
    );
  mkdirSync(output, { recursive: true });
  async function login(user, destination) {
    await page.goto(base);
    await page.locator('#username').fill(user);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(base + destination);
  }
  async function logout() {
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.waitForURL(base + '/');
  }
  await login('chair.demo.chair', '/chair');
  await page.getByRole('heading', { name: 'Complete but Pending', exact: true }).waitFor();
  assert.equal(await page.locator('#chair-list article').count(), 6);
  await page.screenshot({ path: path.join(output, 'demo-chair-overview.png'), fullPage: true });
  const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  for (const [id, value, enabled] of [
    [2, 'Pending', false],
    [3, 'Publish', true],
    [4, 'Do Not Publish', true],
    [5, 'Pending', true],
    [6, 'Publish', false],
  ]) {
    await page.goto(base + `/chair#paper/${id}`);
    await page
      .locator('#chair-paper')
      .getByRole('heading', { name: manifest.papers.find((p) => p.id === id).title, exact: true })
      .waitFor();
    await page
      .locator('#recommendation-summary')
      .getByText(`System recommendation: ${value}`, { exact: true })
      .waitFor();
    assert.equal(await page.locator('#decision-form').isVisible(), enabled);
  }
  await logout();
  await login('demo.author', '/author');
  await page.getByRole('heading', { name: 'Deadline has passed', exact: true }).waitFor();
  assert.equal(await page.locator('#paper-list article').count(), 7);
  await page.goto(base + '/author#view/1');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download sample-paper.pdf' }).click();
  assert.equal((await download).suggestedFilename(), 'sample-paper.pdf');
  await logout();
  await login('demo.jordan', '/reviewer');
  await page.goto(base + '/reviewer#paper/7');
  await page
    .getByText('The review deadline has passed. Your recommendation is locked.', { exact: true })
    .waitFor();
  await logout();
  await login('demo.admin', '/admin');
  await page.getByRole('link', { name: 'Conferences', exact: true }).click();
  await page.getByRole('heading', { name: 'Desktop Demo Workshop', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Closed Deadline Workshop', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: real demo startup, all four role logins, seven prepared papers, recommendation states, decision availability, expired review lock and isolated PDF download.',
  );
} finally {
  await browser?.close();
  if (child.exitCode === null) {
    const done = new Promise((r) => child.once('exit', r));
    child.kill();
    await done;
  }
}
