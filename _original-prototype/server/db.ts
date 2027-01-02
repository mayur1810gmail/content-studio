import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
mkdirSync("data", { recursive: true });
export const db = new DatabaseSync("data/studio.db");
db.exec(`
CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY, text TEXT NOT NULL, language TEXT, format TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS drafts (id INTEGER PRIMARY KEY, ideaId INTEGER REFERENCES ideas(id), platform TEXT NOT NULL, title TEXT, body TEXT NOT NULL, status TEXT DEFAULT 'draft');
`);
db.exec(`CREATE TABLE IF NOT EXISTS assets (id INTEGER PRIMARY KEY, ideaId INTEGER, file TEXT NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL)`);
for (const c of ["date TEXT", "views INTEGER"]) try { db.exec(`ALTER TABLE drafts ADD COLUMN ${c}`); } catch {}
