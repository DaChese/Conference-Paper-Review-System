/*
 * Purpose: create a Reviewer account before the user signs in.
 */

import { config } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';
import { generatePassword, hashPassword } from '../src/services/passwords.js';

// Set up the account here, then give the user their login details separately.
const [username, firstName, lastName, email] = process.argv.slice(2);
if (
  !username ||
  !/^[a-zA-Z0-9._-]{1,64}$/.test(username) ||
  !firstName?.trim() ||
  !lastName?.trim() ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')
) {
  throw new Error(
    'Usage: npm run reviewer:create -- username "First name" "Last name" email@example.com',
  );
}
const password = generatePassword();
const hash = await hashPassword(password);
const db = openDatabase(config.databasePath);
try {
  migrate(db);
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM Account WHERE username=?').get(username))
      throw new Error('Username already exists. No account was changed.');
    db.prepare('INSERT INTO Account VALUES (?,?,?,?,?)').run(
      username,
      hash,
      firstName.trim(),
      lastName.trim(),
      email.trim(),
    );
    db.prepare('INSERT INTO AccountRole VALUES (?,?)').run(username, 'Reviewer');
  }).immediate();
  console.log(
    `Reviewer created. Save these credentials now.\nUsername: ${username}\nPassword: ${password}`,
  );
} finally {
  db.close();
}
