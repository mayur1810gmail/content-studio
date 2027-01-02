import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { migrations } from "./migrations.ts";

const DB_FILE = "data/studio.db";

mkdirSync("data/assets", { recursive: true });
// `let`: a restore swaps the file and reopens it; importers see the new handle (live binding).
export let db = openDb();

function openDb() {
  const handle = new DatabaseSync(DB_FILE);
  handle.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  return handle;
}

function ready() {
  migrate();
  db.exec("PRAGMA foreign_keys = ON");
}
ready();

export const DB_PATH = DB_FILE;

/** Closes the database, runs swap() (files may be replaced), then reopens and migrates. */
export function reopenDb(swap: () => void) {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  try {
    swap();
  } finally {
    db = openDb();
    ready();
  }
}

function migrate() {
  const current = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (current >= migrations.length) return;

  const hasData =
    (db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get() as { n: number }).n > 0;
  if (hasData) {
    mkdirSync("data/backups", { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = `data/backups/studio-v${current}-${stamp}.db`;
    db.exec(`VACUUM INTO '${backup}'`);
    console.log(`Database backed up to ${backup} before migrating.`);
  }

  // Foreign keys must be off while tables are rebuilt; this pragma is ignored inside a transaction.
  db.exec("PRAGMA foreign_keys = OFF");
  for (let v = current; v < migrations.length; v++) {
    db.exec("BEGIN");
    try {
      migrations[v](db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
      console.log(`Database migrated to version ${v + 1}.`);
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`Database migration ${v + 1} failed: ${(e as Error).message}`);
    }
  }
}

/** Run fn inside a transaction; rolls back if it throws. Nested calls join the outer one. */
export function transaction<T>(fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");
