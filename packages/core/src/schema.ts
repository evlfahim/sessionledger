import type Database from "better-sqlite3";
import { syncAllFts } from "./search.js";

export const SCHEMA_VERSION = 3;

export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        tool TEXT NOT NULL,
        model TEXT,
        project_path TEXT,
        transcript_path TEXT,
        started_at INTEGER,
        ended_at INTEGER,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
      );

      CREATE TABLE IF NOT EXISTS prompts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        prompt_text TEXT NOT NULL,
        reply_text TEXT,
        created_at INTEGER,
        UNIQUE (session_id, seq)
      );

      CREATE TABLE IF NOT EXISTS diffs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        prompt_id INTEGER REFERENCES prompts(id) ON DELETE SET NULL,
        file_path TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('added','modified','deleted','renamed')),
        patch TEXT,
        created_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS test_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        prompt_id INTEGER REFERENCES prompts(id) ON DELETE SET NULL,
        command TEXT NOT NULL,
        exit_code INTEGER,
        output TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pass','fail','pending')),
        created_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS commits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        prompt_id INTEGER REFERENCES prompts(id) ON DELETE SET NULL,
        sha TEXT NOT NULL,
        message TEXT NOT NULL,
        author TEXT,
        repo_path TEXT,
        committed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_prompts_session ON prompts(session_id, seq);
      CREATE INDEX IF NOT EXISTS idx_diffs_session ON diffs(session_id);
      CREATE INDEX IF NOT EXISTS idx_diffs_prompt ON diffs(prompt_id);
      CREATE INDEX IF NOT EXISTS idx_test_runs_session ON test_runs(session_id);
      CREATE INDEX IF NOT EXISTS idx_test_runs_prompt ON test_runs(prompt_id);
      CREATE INDEX IF NOT EXISTS idx_commits_session ON commits(session_id);
      CREATE INDEX IF NOT EXISTS idx_commits_prompt ON commits(prompt_id);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
        source,
        session_id,
        ref_id,
        text,
        tokenize = 'porter unicode61'
      );
    `,
  },
  {
    version: 3,
    sql: `SELECT 1;`,
  },
];

export function migrate(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL DEFAULT (strftime('%s','now')))`);
  const applied = new Set(
    (db.prepare("SELECT version FROM schema_migrations").all() as { version: number }[]).map((r) => r.version)
  );
  const insert = db.prepare("INSERT INTO schema_migrations(version) VALUES (?)");
  let backfill = false;
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const run = db.transaction(() => {
      db.exec(m.sql);
      insert.run(m.version);
    });
    run();
    if (m.version === 3) backfill = true;
  }
  if (backfill) syncAllFts(db);
}

export function schemaVersion(db: Database.Database): number {
  const row = db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null };
  return row?.v ?? 0;
}
