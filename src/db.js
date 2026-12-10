'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('./config');

let db;

function now() {
  return new Date().toISOString();
}

/** Applies every migrations/*.sql file not yet recorded in schema_migrations, in order, each in a transaction. */
function migrate(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const dir = path.join(config.root, 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const applied = new Set(database.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  const ran = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    database.transaction(() => {
      database.exec(sql);
      database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(file, now());
    })();
    ran.push(file);
  }
  return ran;
}

function open(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = new Database(dbPath);
  database.pragma('journal_mode = WAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  database.pragma('synchronous = NORMAL');
  return database;
}

function get() {
  if (!db) {
    db = open();
    migrate(db);
  }
  return db;
}

function close() {
  if (db) db.close();
  db = undefined;
}

module.exports = { get, open, migrate, close, now };
