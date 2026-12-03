/*
 * Purpose: open storage, apply migrations, and start the server.
 */

import { config } from './config.js';
import { createApp } from './app.js';
import { openDatabase } from './db/connection.js';
import { migrate } from './db/migrate.js';
import path from 'node:path';
import { mkdirSync, accessSync, constants } from 'node:fs';
import { SQLiteSessionStore } from './db/session-store.js';
import { sessionSecret } from './services/session-secret.js';

const db = openDatabase(config.databasePath);
const directory = path.dirname(config.databasePath);
const store = new SQLiteSessionStore(path.join(directory, 'sessions.sqlite'));
try {
  mkdirSync(config.uploadDirectory, { recursive: true });
  accessSync(config.uploadDirectory, constants.W_OK);
  // Get the database ready before allowing requests.
  migrate(db);
  const server = createApp(db, { ...config, store, secret: sessionSecret(directory) }).listen(
    config.port,
    config.host,
    () => {
      console.log(`Conference Paper Review System: http://${config.host}:${config.port}`);
    },
  );
  server.on('error', (error) => {
    console.error(error.message);
    db.close();
    store.close();
    process.exitCode = 1;
  });
  // Close the app database and sessions when the server stops.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () =>
      server.close(() => {
        db.close();
        store.close();
      }),
    );
  }
} catch (error) {
  db.close();
  store.close();
  throw error;
}
