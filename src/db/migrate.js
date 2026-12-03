/*
 * Purpose: apply new database changes without changing earlier migrations.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultDirectory = fileURLToPath(new URL('./migrations/', import.meta.url));

export function migrate(db, directory = defaultDirectory) {
  // Keep the schema changes and their tracking records in the same transaction.
  return db
    .transaction(() => {
      db.exec(`CREATE TABLE IF NOT EXISTS _Migration (
      name TEXT PRIMARY KEY NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    ) STRICT`);
      const files = readdirSync(directory)
        .filter((name) => /^\d{3}_[\w-]+\.sql$/.test(name))
        .sort();
      const applied = db.prepare('SELECT name, checksum FROM _Migration ORDER BY name').all();
      for (const row of applied) {
        if (!files.includes(row.name)) throw new Error(`Applied migration is missing: ${row.name}`);
      }
      const completed = [];
      for (const name of files) {
        const sql = readFileSync(path.join(directory, name), 'utf8');
        const checksum = createHash('sha256').update(sql).digest('hex');
        const previous = applied.find((row) => row.name === name);
        // An applied migration should stay unchanged. Put later schema changes in a new file.
        if (previous) {
          if (previous.checksum !== checksum)
            throw new Error(`Applied migration was modified: ${name}`);
          continue;
        }
        if (applied.some((row) => row.name > name))
          throw new Error(`Migration is out of order: ${name}`);
        db.exec(sql);
        db.prepare('INSERT INTO _Migration (name, checksum) VALUES (?, ?)').run(name, checksum);
        completed.push(name);
      }
      return completed;
    })
    .immediate();
}
