/*
 * Purpose: start the selected demo with its own database and uploads.
 */

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const { directory } = JSON.parse(readFileSync(path.join(root, 'data', 'demo-latest.json'), 'utf8'));
const relative = path.relative(path.join(root, 'data', 'demos'), path.resolve(directory));
if (
  !relative ||
  relative.startsWith('..') ||
  path.isAbsolute(relative) ||
  !existsSync(path.join(directory, 'manifest.json'))
)
  throw new Error('Invalid demo folder. Run npm run demo:create first.');
process.env.DATABASE_PATH = path.join(directory, 'conference.sqlite');
process.env.UPLOAD_DIRECTORY = path.join(directory, 'uploads');
process.env.HOST = '127.0.0.1';
process.env.PORT = process.env.DEMO_PORT || '3001';
console.log(`Using isolated demo: ${directory}`);
await import('../src/server.js');
