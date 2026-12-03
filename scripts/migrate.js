/*
 * Purpose: apply pending migrations to the configured database.
 */

import { config } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { migrate } from '../src/db/migrate.js';

const db = openDatabase(config.databasePath);
try {
  const applied = migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
  console.log(`Database: ${config.databasePath}`);
} finally {
  db.close();
}
