const fs = require("fs");
const f = "server/db/migrations.ts";
let s = fs.readFileSync(f, "utf8");
const add = `
  // 8. Phase 7: cast (consistent characters and products), social post maker,
  //    repurposing, workflows (custom automations) and the chat assistant.
  (db) => {
    addColumnIfMissing(db, "ad_projects", "characterId", "INTEGER REFERENCES characters(id) ON DELETE SET NULL");
    db.exec(\`
      CREATE TABLE characters (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'character' CHECK (kind IN ('character','product')),
        description TEXT NOT NULL DEFAULT '',
        refs TEXT NOT NULL DEFAULT '[]',
        refUrl TEXT,
        notes TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE post_projects (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        brief TEXT NOT NULL,
        tools TEXT NOT NULL DEFAULT '{}',
        characterId INTEGER REFERENCES characters(id) ON DELETE SET NULL,
        plan TEXT,
        slides TEXT NOT NULL DEFAULT '[]',
        ideaId INTEGER REFERENCES ideas(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        updated TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE repurposes (
        id INTEGER PRIMARY KEY,
        source TEXT NOT NULL,
        targets TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'same',
        result TEXT,
        ideaId INTEGER REFERENCES ideas(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE workflows (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        trigger TEXT NOT NULL DEFAULT '{"type":"manual"}',
        steps TEXT NOT NULL DEFAULT '[]',
        lastRun TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE workflow_runs (
        id INTEGER PRIMARY KEY,
        workflowId INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting','done','failed')),
        step INTEGER NOT NULL DEFAULT 0,
        ctx TEXT NOT NULL DEFAULT '{}',
        log TEXT NOT NULL DEFAULT '[]',
        waitKind TEXT,
        waitId INTEGER,
        error TEXT,
        source TEXT NOT NULL DEFAULT 'manual',
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX workflow_runs_wf ON workflow_runs(workflowId);

      CREATE TABLE chat_messages (
        id INTEGER PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('user','assistant','result')),
        text TEXT NOT NULL,
        actions TEXT NOT NULL DEFAULT '[]',
        taskId INTEGER,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
    \`);
  },
];

function addColumnIfMissing`;
s = s.replace(/\n\];\n\nfunction addColumnIfMissing/, add);
fs.writeFileSync(f, s);
console.log("ok");
