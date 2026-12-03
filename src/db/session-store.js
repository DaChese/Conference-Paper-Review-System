/*
 * Purpose: save login sessions separately from the project tables.
 */

import session from 'express-session';
import { openDatabase } from './connection.js';

// Login sessions have their own database, separate from the eight project tables.
export class SQLiteSessionStore extends session.Store {
  constructor(filename) {
    super();
    this.db = openDatabase(filename);
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS Session (sid TEXT PRIMARY KEY, expires INTEGER NOT NULL, data TEXT NOT NULL) STRICT',
    );
    // Clear expired sessions when the store opens. Reads below also ignore expired records.
    this.db.prepare('DELETE FROM Session WHERE expires <= ?').run(Date.now());
  }
  // Return null for a missing or expired session so it cannot be used to stay signed in.
  get(sid, callback) {
    try {
      const row = this.db
        .prepare('SELECT data FROM Session WHERE sid = ? AND expires > ?')
        .get(sid, Date.now());
      callback(null, row ? JSON.parse(row.data) : null);
    } catch (error) {
      callback(error);
    }
  }
  // Save the session in SQLite so restarting the app does not erase active logins.
  set(sid, value, callback = () => {}) {
    try {
      const expires = new Date(value.cookie.expires).getTime();
      this.db
        .prepare(
          'INSERT INTO Session VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET expires=excluded.expires, data=excluded.data',
        )
        .run(sid, expires, JSON.stringify(value));
      callback();
    } catch (error) {
      callback(error);
    }
  }
  // Logout removes the server record, so replaying the old cookie will not restore it.
  destroy(sid, callback = () => {}) {
    try {
      this.db.prepare('DELETE FROM Session WHERE sid = ?').run(sid);
      callback();
    } catch (error) {
      callback(error);
    }
  }
  // Refresh only a live session. A request finishing after logout must not
  // recreate the deleted session or overwrite newer authentication data.
  touch(sid, value, callback = () => {}) {
    try {
      this.db
        .prepare('UPDATE Session SET expires = ? WHERE sid = ? AND expires > ?')
        .run(new Date(value.cookie.expires).getTime(), sid, Date.now());
      callback();
    } catch (error) {
      callback(error);
    }
  }
  close() {
    this.db.close();
  }
}
