import type { DatabaseSync } from "node:sqlite";

/**
 * Ordered schema migrations. Each runs once, inside a transaction, and bumps
 * PRAGMA user_version to its position (1-based). Never edit a migration that
 * has shipped: add a new one instead.
 */
export const migrations: ((db: DatabaseSync) => void)[] = [
  // 1. Prototype schema. Idempotent, so it also adopts databases created by
  //    the prototype before migrations existed.
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY, text TEXT NOT NULL, language TEXT, format TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS drafts (id INTEGER PRIMARY KEY, ideaId INTEGER REFERENCES ideas(id), platform TEXT NOT NULL, title TEXT, body TEXT NOT NULL, status TEXT DEFAULT 'draft');
      CREATE TABLE IF NOT EXISTS assets (id INTEGER PRIMARY KEY, ideaId INTEGER, file TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL);
    `);
    addColumnIfMissing(db, "drafts", "date", "TEXT");
    addColumnIfMissing(db, "drafts", "views", "INTEGER");
  },

  // 2. The brief's real tables. Moves prototype data out of `records`
  //    and out of drafts.date / drafts.views.
  (db) => {
    // Ideas: split tone out of the old "tone: X" format string; add scoring fields.
    addColumnIfMissing(db, "ideas", "tone", "TEXT");
    addColumnIfMissing(db, "ideas", "score", "INTEGER");
    addColumnIfMissing(db, "ideas", "tags", "TEXT NOT NULL DEFAULT '[]'");
    addColumnIfMissing(db, "ideas", "status", "TEXT NOT NULL DEFAULT 'new'");
    db.exec(`UPDATE ideas SET tone = substr(format, 7), format = NULL WHERE format LIKE 'tone: %'`);

    // Assets: prepare for the asset library (voice, clips, licences, sources).
    addColumnIfMissing(db, "assets", "kind", "TEXT NOT NULL DEFAULT 'image'");
    addColumnIfMissing(db, "assets", "source", "TEXT");
    addColumnIfMissing(db, "assets", "licence", "TEXT");
    addColumnIfMissing(db, "assets", "created", "TEXT");
    db.exec(`UPDATE assets SET created = CURRENT_TIMESTAMP WHERE created IS NULL`);

    db.exec(`
      CREATE TABLE drafts_new (
        id INTEGER PRIMARY KEY,
        ideaId INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','rejected','posted')),
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO drafts_new (id, ideaId, platform, title, body, status)
        SELECT id, ideaId, platform, COALESCE(title, ''), body,
               CASE WHEN status IN ('draft','approved','rejected','posted') THEN status ELSE 'draft' END
        FROM drafts WHERE ideaId IN (SELECT id FROM ideas);

      CREATE TABLE versions (
        id INTEGER PRIMARY KEY,
        draftId INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX versions_draft ON versions(draftId);

      CREATE TABLE channels (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT, handle TEXT, niche TEXT, link TEXT,
        followers INTEGER,
        status TEXT,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE schedule (
        id INTEGER PRIMARY KEY,
        draftId INTEGER NOT NULL UNIQUE REFERENCES drafts(id) ON DELETE CASCADE,
        channelId INTEGER REFERENCES channels(id) ON DELETE SET NULL,
        date TEXT NOT NULL,
        time TEXT,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX schedule_date ON schedule(date);

      CREATE TABLE metrics (
        id INTEGER PRIMARY KEY,
        draftId INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        recorded TEXT NOT NULL DEFAULT (date('now')),
        views INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, followers INTEGER
      );
      CREATE INDEX metrics_draft ON metrics(draftId, recorded);

      CREATE TABLE brands (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        contact TEXT, stage TEXT,
        value REAL,
        followUp TEXT,
        notes TEXT,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE transactions (
        id INTEGER PRIMARY KEY,
        date TEXT NOT NULL,
        item TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
        amount REAL NOT NULL,
        category TEXT,
        brandId INTEGER REFERENCES brands(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE goals (
        id INTEGER PRIMARY KEY,
        goal TEXT NOT NULL,
        due TEXT,
        status TEXT,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE scripts (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        script TEXT NOT NULL,
        look TEXT,
        created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE jobs (
        id INTEGER PRIMARY KEY,
        type TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
        attempts INTEGER NOT NULL DEFAULT 0,
        maxAttempts INTEGER NOT NULL DEFAULT 3,
        runAt TEXT NOT NULL DEFAULT (datetime('now')),
        result TEXT,
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        started TEXT,
        finished TEXT
      );
      CREATE INDEX jobs_next ON jobs(status, runAt);

      -- Old drafts.date / drafts.views -> schedule / metrics
      INSERT INTO schedule (draftId, date)
        SELECT d.id, o.date FROM drafts o JOIN drafts_new d ON d.id = o.id WHERE COALESCE(o.date, '') <> '';
      INSERT INTO metrics (draftId, views)
        SELECT d.id, o.views FROM drafts o JOIN drafts_new d ON d.id = o.id WHERE o.views IS NOT NULL;

      DROP TABLE drafts;
      ALTER TABLE drafts_new RENAME TO drafts;
      CREATE INDEX drafts_idea ON drafts(ideaId);

      -- Prototype records -> real tables
      INSERT INTO channels (name, platform, handle, niche, link, followers, status)
        SELECT json_extract(data, '$."account name"'), json_extract(data, '$.platform'), json_extract(data, '$.handle'),
               json_extract(data, '$.niche'), json_extract(data, '$.link'),
               CAST(NULLIF(json_extract(data, '$.followers'), '') AS INTEGER), json_extract(data, '$.status')
        FROM records WHERE type = 'Accounts' AND COALESCE(json_extract(data, '$."account name"'), '') <> '';
      INSERT INTO brands (name, contact, stage, value, followUp)
        SELECT json_extract(data, '$.brand'), json_extract(data, '$.contact'), json_extract(data, '$.stage'),
               CAST(NULLIF(json_extract(data, '$.value'), '') AS REAL), NULLIF(json_extract(data, '$."follow up date"'), '')
        FROM records WHERE type = 'Brands' AND COALESCE(json_extract(data, '$.brand'), '') <> '';
      INSERT INTO transactions (date, item, kind, amount)
        SELECT COALESCE(NULLIF(json_extract(data, '$.date'), ''), date('now')), json_extract(data, '$.item'), 'income',
               CAST(json_extract(data, '$.income') AS REAL)
        FROM records WHERE type = 'Money' AND CAST(COALESCE(json_extract(data, '$.income'), 0) AS REAL) > 0;
      INSERT INTO transactions (date, item, kind, amount)
        SELECT COALESCE(NULLIF(json_extract(data, '$.date'), ''), date('now')), json_extract(data, '$.item'), 'expense',
               CAST(json_extract(data, '$.expense') AS REAL)
        FROM records WHERE type = 'Money' AND CAST(COALESCE(json_extract(data, '$.expense'), 0) AS REAL) > 0;
      INSERT INTO goals (goal, due, status)
        SELECT json_extract(data, '$.goal'), NULLIF(json_extract(data, '$."due date"'), ''), json_extract(data, '$.status')
        FROM records WHERE type = 'Goals' AND COALESCE(json_extract(data, '$.goal'), '') <> '';
      INSERT INTO scripts (title, script)
        SELECT json_extract(data, '$.title'), json_extract(data, '$.script')
        FROM records WHERE type = 'Videos' AND json_extract(data, '$.script') IS NOT NULL;

      -- Kept, not dropped, in case anything was missed. Safe to drop later.
      ALTER TABLE records RENAME TO records_legacy;
    `);
  },

  // 3. Phase 2: agent chain (runs and steps), settings, idea scoring reasons,
  //    video scripts linked to ideas, posted date for the streak.
  (db) => {
    db.exec(`
      CREATE TABLE runs (
        id INTEGER PRIMARY KEY,
        ideaId INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','waiting','done','failed')),
        source TEXT NOT NULL DEFAULT 'manual',
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX runs_idea ON runs(ideaId);

      CREATE TABLE steps (
        id INTEGER PRIMARY KEY,
        runId INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','waiting','done','failed')),
        prompt TEXT,
        output TEXT,
        summary TEXT,
        error TEXT,
        provider TEXT,
        started TEXT,
        finished TEXT
      );
      CREATE INDEX steps_run ON steps(runId, position);

      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    addColumnIfMissing(db, "ideas", "scoreReason", "TEXT");
    addColumnIfMissing(db, "scripts", "ideaId", "INTEGER REFERENCES ideas(id) ON DELETE SET NULL");
    addColumnIfMissing(db, "scripts", "scenes", "TEXT");
    addColumnIfMissing(db, "drafts", "posted", "TEXT");
    db.exec(`UPDATE drafts SET posted = updated WHERE status = 'posted' AND posted IS NULL`);
  },

  // 4. Phase 3: asset library details, voice and music per video script, renders.
  (db) => {
    addColumnIfMissing(db, "assets", "name", "TEXT");
    addColumnIfMissing(db, "assets", "mime", "TEXT");
    addColumnIfMissing(db, "assets", "size", "INTEGER");
    addColumnIfMissing(db, "assets", "notes", "TEXT");
    addColumnIfMissing(db, "scripts", "voiceAssetId", "INTEGER REFERENCES assets(id) ON DELETE SET NULL");
    addColumnIfMissing(db, "scripts", "musicAssetId", "INTEGER REFERENCES assets(id) ON DELETE SET NULL");
    db.exec(`
      UPDATE assets SET source = COALESCE(source, 'uploaded') WHERE kind = 'image';
      CREATE TABLE renders (
        id INTEGER PRIMARY KEY,
        scriptId INTEGER NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
        assetId INTEGER REFERENCES assets(id) ON DELETE SET NULL,
        options TEXT NOT NULL DEFAULT '{}',
        seconds REAL,
        warnings TEXT,
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX renders_script ON renders(scriptId);
    `);
  },

  // 5. Phase 4: richer metrics, follower history, weekly reviews and actions,
  //    brand CRM (timeline, pitches), measurable goals, one-off AI tasks,
  //    and a log of every paid call.
  (db) => {
    addColumnIfMissing(db, "metrics", "saves", "INTEGER");
    addColumnIfMissing(db, "metrics", "retention", "REAL"); // average % watched, 0–100
    addColumnIfMissing(db, "brands", "email", "TEXT");
    addColumnIfMissing(db, "brands", "website", "TEXT");
    addColumnIfMissing(db, "brands", "category", "TEXT");
    addColumnIfMissing(db, "brands", "lastContact", "TEXT");
    addColumnIfMissing(db, "goals", "metric", "TEXT");
    addColumnIfMissing(db, "goals", "target", "REAL");
    db.exec(`
      CREATE TABLE channel_stats (
        id INTEGER PRIMARY KEY,
        channelId INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        followers INTEGER NOT NULL,
        UNIQUE (channelId, date)
      );
      INSERT INTO channel_stats (channelId, date, followers)
        SELECT id, date('now', 'localtime'), followers FROM channels WHERE followers IS NOT NULL;

      CREATE TABLE ai_tasks (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        refId INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting','done','failed')),
        prompt TEXT,
        output TEXT,
        error TEXT,
        provider TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX ai_tasks_ref ON ai_tasks(kind, refId);

      CREATE TABLE reviews (
        id INTEGER PRIMARY KEY,
        start TEXT NOT NULL,
        end TEXT NOT NULL,
        stats TEXT NOT NULL,
        insights TEXT NOT NULL DEFAULT '[]',
        summary TEXT,
        result TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE actions (
        id INTEGER PRIMARY KEY,
        reviewId INTEGER REFERENCES reviews(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        why TEXT,
        done INTEGER NOT NULL DEFAULT 0,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE brand_events (
        id INTEGER PRIMARY KEY,
        brandId INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        kind TEXT NOT NULL,
        text TEXT NOT NULL,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX brand_events_brand ON brand_events(brandId, date);

      CREATE TABLE pitches (
        id INTEGER PRIMARY KEY,
        brandId INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
        brief TEXT,
        subject TEXT,
        email TEXT,
        dm TEXT,
        sampleAd TEXT,
        status TEXT NOT NULL DEFAULT 'generating'
          CHECK (status IN ('generating','draft','sent','replied','won','lost')),
        sent TEXT,
        scriptId INTEGER REFERENCES scripts(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX pitches_brand ON pitches(brandId);

      CREATE TABLE paid_usage (
        id INTEGER PRIMARY KEY,
        service TEXT NOT NULL,
        units REAL NOT NULL,
        detail TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  },

  // 6. Phase 5: publishing. Connected accounts (tokens encrypted), one
  //    publication per draft, and the video or image chosen for a draft.
  (db) => {
    addColumnIfMissing(db, "drafts", "assetId", "INTEGER REFERENCES assets(id) ON DELETE SET NULL");
    addColumnIfMissing(db, "drafts", "url", "TEXT");
    db.exec(`
      CREATE TABLE connections (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL UNIQUE CHECK (platform IN ('youtube','meta','linkedin')),
        name TEXT,
        secret TEXT NOT NULL,
        settings TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','error')),
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        updated TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE publications (
        id INTEGER PRIMARY KEY,
        draftId INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        target TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','publishing','published','failed')),
        source TEXT NOT NULL DEFAULT 'manual',
        options TEXT NOT NULL DEFAULT '{}',
        remoteId TEXT,
        url TEXT,
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX publications_draft ON publications(draftId);
    `);
  },
  // 7. Phase 6: ad video maker. One row per ad, its scenes kept as JSON;
  //    paid AI clip requests (Kling) tracked separately; video size per script.
  (db) => {
    addColumnIfMissing(db, "scripts", "format", "TEXT NOT NULL DEFAULT '9:16'");
    addColumnIfMissing(db, "ai_tasks", "meta", "TEXT");
    db.exec(`
      CREATE TABLE ad_projects (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        brief TEXT NOT NULL,
        tools TEXT NOT NULL DEFAULT '{}',
        stage TEXT NOT NULL DEFAULT 'script' CHECK (stage IN ('script','plan','assets')),
        script TEXT,
        scriptApproved INTEGER NOT NULL DEFAULT 0,
        style TEXT NOT NULL DEFAULT '{}',
        scenes TEXT NOT NULL DEFAULT '[]',
        extras TEXT,
        scriptId INTEGER REFERENCES scripts(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        updated TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE ad_clips (
        id INTEGER PRIMARY KEY,
        adId INTEGER NOT NULL REFERENCES ad_projects(id) ON DELETE CASCADE,
        scene INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
        remoteId TEXT,
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        finished TEXT
      );
      CREATE INDEX ad_clips_ad ON ad_clips(adId);
    `);
  },
  // 8. Phase 7: cast (consistent characters and products), social post maker,
  //    repurposing, workflows (custom automations) and the chat assistant.
  (db) => {
    db.exec(`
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
    `);
    addColumnIfMissing(db, "ad_projects", "characterId", "INTEGER REFERENCES characters(id) ON DELETE SET NULL");
  },
  // 9. Phase 8: comments inbox, trends radar, channel voices + hook lab,
  //    personal manager, notifications (in-app + web push), paired phones.
  (db) => {
    db.exec(`
      CREATE TABLE comments (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL,
        externalId TEXT,
        draftId INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
        postRef TEXT,
        author TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL,
        published TEXT,
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','replied','ignored')),
        flag TEXT,
        reply TEXT,
        replyState TEXT NOT NULL DEFAULT 'none' CHECK (replyState IN ('none','suggested','approved','sent','failed')),
        replyError TEXT,
        brandId INTEGER REFERENCES brands(id) ON DELETE SET NULL,
        created TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (platform, externalId)
      );
      CREATE INDEX comments_status ON comments(status);

      CREATE TABLE trend_sources (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('google-trends','reddit','youtube-channel','rss')),
        name TEXT NOT NULL,
        value TEXT NOT NULL,
        niche TEXT NOT NULL DEFAULT 'any',
        enabled INTEGER NOT NULL DEFAULT 1,
        lastFetched TEXT,
        error TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE trends (
        id INTEGER PRIMARY KEY,
        sourceId INTEGER NOT NULL REFERENCES trend_sources(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        published TEXT,
        views INTEGER,
        score REAL NOT NULL DEFAULT 0,
        niche TEXT,
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','saved','dismissed')),
        ideaId INTEGER REFERENCES ideas(id) ON DELETE SET NULL,
        fetched TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (sourceId, url)
      );
      CREATE TABLE trend_briefs (
        id INTEGER PRIMARY KEY,
        summary TEXT,
        ideas TEXT NOT NULL DEFAULT '[]',
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE voices (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        niche TEXT NOT NULL DEFAULT '',
        language TEXT NOT NULL DEFAULT 'English',
        tone TEXT NOT NULL DEFAULT '',
        audience TEXT NOT NULL DEFAULT '',
        dos TEXT NOT NULL DEFAULT '',
        donts TEXT NOT NULL DEFAULT '',
        keywords TEXT NOT NULL DEFAULT '',
        learned TEXT NOT NULL DEFAULT '{"rules":[],"hooks":[],"avoid":[]}',
        learnedAt TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE hook_tests (
        id INTEGER PRIMARY KEY,
        ideaId INTEGER REFERENCES ideas(id) ON DELETE SET NULL,
        voiceId INTEGER REFERENCES voices(id) ON DELETE SET NULL,
        topic TEXT NOT NULL,
        variants TEXT NOT NULL DEFAULT '[]',
        winner INTEGER,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','done')),
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE tasks (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT,
        list TEXT NOT NULL DEFAULT 'personal',
        due TEXT,
        time TEXT,
        repeat TEXT NOT NULL DEFAULT 'none' CHECK (repeat IN ('none','daily','weekly','monthly')),
        priority INTEGER NOT NULL DEFAULT 0,
        done INTEGER NOT NULL DEFAULT 0,
        doneAt TEXT,
        reminded TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE habits (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        perWeek INTEGER NOT NULL DEFAULT 7,
        archived INTEGER NOT NULL DEFAULT 0,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE habit_logs (
        habitId INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        PRIMARY KEY (habitId, date)
      );
      CREATE TABLE notes (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        updated TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE bills (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        dueDay INTEGER NOT NULL CHECK (dueDay BETWEEN 1 AND 31),
        category TEXT,
        autopay INTEGER NOT NULL DEFAULT 0,
        paidMonth TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE expenses (
        id INTEGER PRIMARY KEY,
        date TEXT NOT NULL,
        amount REAL NOT NULL,
        kind TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('income','expense')),
        category TEXT NOT NULL DEFAULT 'other',
        note TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE notifications (
        id INTEGER PRIMARY KEY,
        key TEXT UNIQUE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        link TEXT,
        read INTEGER NOT NULL DEFAULT 0,
        pushed INTEGER NOT NULL DEFAULT 0,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE push_subscriptions (
        id INTEGER PRIMARY KEY,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        label TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE devices (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        tokenHash TEXT NOT NULL UNIQUE,
        lastSeen TEXT,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    addColumnIfMissing(db, "ideas", "voiceId", "INTEGER REFERENCES voices(id) ON DELETE SET NULL");
    addColumnIfMissing(db, "ideas", "source", "TEXT");
    addColumnIfMissing(db, "post_projects", "voiceId", "INTEGER REFERENCES voices(id) ON DELETE SET NULL");
  },

  // 10 — Phase 9: owner login, sessions, security log, past posts for growth analysis.
  (db) => {
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        passHash TEXT NOT NULL,
        totp TEXT,
        recovery TEXT,
        passChanged TEXT NOT NULL DEFAULT (datetime('now')),
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE sessions (
        id INTEGER PRIMARY KEY,
        tokenHash TEXT NOT NULL UNIQUE,
        userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ip TEXT,
        agent TEXT,
        remember INTEGER NOT NULL DEFAULT 0,
        reauthAt TEXT,
        locked INTEGER NOT NULL DEFAULT 0,
        lastSeen TEXT NOT NULL DEFAULT (datetime('now')),
        expires TEXT NOT NULL,
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE security_log (
        id INTEGER PRIMARY KEY,
        event TEXT NOT NULL,
        detail TEXT,
        ip TEXT,
        at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX security_log_at ON security_log(at);
      CREATE TABLE past_posts (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL CHECK (platform IN ('youtube','instagram','facebook','linkedin')),
        externalId TEXT NOT NULL,
        title TEXT,
        caption TEXT,
        url TEXT,
        format TEXT NOT NULL DEFAULT 'post',
        published TEXT,
        durationSec INTEGER,
        views INTEGER,
        likes INTEGER,
        comments INTEGER,
        shares INTEGER,
        saves INTEGER,
        reach INTEGER,
        avgViewPct REAL,
        subsGained INTEGER,
        source TEXT NOT NULL DEFAULT 'csv',
        draftId INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
        imported TEXT NOT NULL DEFAULT (datetime('now')),
        updated TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (platform, externalId)
      );
      CREATE INDEX past_posts_published ON past_posts(published);
      CREATE TABLE growth_reports (
        id INTEGER PRIMARY KEY,
        platform TEXT,
        summary TEXT,
        ideas TEXT NOT NULL DEFAULT '[]',
        created TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  },
];

function addColumnIfMissing(db: DatabaseSync, table: string, column: string, type: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
