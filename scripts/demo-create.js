/*
 * Purpose: prepare a new demo without overwriting earlier runs.
 */

import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { projectRoot } from '../src/config.js';
import { createDemo } from './demo-data.js';
const demo = await createDemo(path.join(projectRoot, 'data', 'demos'));
writeFileSync(
  path.join(projectRoot, 'data', 'demo-latest.json'),
  JSON.stringify({ directory: demo.directory }, null, 2),
);
console.log(
  `Fresh demo created: ${demo.directory}\nAccounts/password: ${path.join(demo.directory, 'credentials.txt')}\nUpload sample: ${path.join(demo.directory, 'sample-paper.pdf')}\nStart with npm run demo:start. Existing application data and earlier demos were preserved.`,
);
