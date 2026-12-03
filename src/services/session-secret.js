/*
 * Purpose: keep the session signing secret stable across restarts.
 */

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function sessionSecret(directory) {
  if (process.env.SESSION_SECRET) {
    if (process.env.SESSION_SECRET.length < 32)
      throw new Error('SESSION_SECRET must contain at least 32 characters.');
    return process.env.SESSION_SECRET;
  }
  mkdirSync(directory, { recursive: true });
  const filename = path.join(directory, 'session-secret');
  // Create the secret once and keep it across restarts, so existing session cookies still work.
  // The exclusive write flag also keeps a second startup from overwriting it.
  try {
    writeFileSync(filename, randomBytes(48).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return readFileSync(filename, 'utf8').trim();
}
