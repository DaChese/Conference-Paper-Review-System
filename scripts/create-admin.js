/*
 * Purpose: create an Administrator account and show its generated login details.
 */

import { config } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { generatePassword, hashPassword } from '../src/services/passwords.js';

const username = process.argv[2] || 'admin';
if (!/^[a-zA-Z0-9._-]{1,64}$/.test(username))
  throw new Error('Use a username of 1–64 letters, numbers, dots, underscores, or hyphens.');
// This gives us the first login without adding a public account-registration page.
const password = generatePassword();
const hash = await hashPassword(password);
const db = openDatabase(config.databasePath);
try {
  migrate(db);
  db.transaction(() => {
    // Running this again should not reset an existing administrator account.
    if (db.prepare('SELECT 1 FROM Account WHERE username = ?').get(username))
      throw new Error('Username already exists. No account was changed.');
    db.prepare('INSERT INTO Account VALUES (?, ?, ?, ?, ?)').run(
      username,
      hash,
      'System',
      'Administrator',
      `${username}@example.test`,
    );
    db.prepare('INSERT INTO AccountRole VALUES (?, ?)').run(username, 'Administrator');
  }).immediate();
  console.log(
    `Administrator created. Save these credentials now.\nUsername: ${username}\nPassword: ${password}`,
  );
} finally {
  db.close();
}
