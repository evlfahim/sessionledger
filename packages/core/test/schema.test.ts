import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { migrate, schemaVersion, SCHEMA_VERSION } from "../src/index.js";

describe("schema migration", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); });

  it("creates all tables and reports version", () => {
    migrate(db);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name);
    for (const t of ["sessions","prompts","diffs","test_runs","commits","schema_migrations"]) {
      expect(tables).toContain(t);
    }
  });

  it("is idempotent", () => {
    migrate(db); migrate(db);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
  });

  it("enforces FK and unique constraints", () => {
    db.pragma("foreign_keys = ON");
    migrate(db);
    db.prepare("INSERT INTO sessions(id, tool) VALUES ('s1','claude')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text) VALUES ('s1', 0, 'hi')").run();
    expect(() => db.prepare("INSERT INTO prompts(session_id, seq, prompt_text) VALUES ('s1', 0, 'dup')").run()).toThrow();
    expect(() => db.prepare("INSERT INTO prompts(session_id, seq, prompt_text) VALUES ('nope', 1, 'x')").run()).toThrow();
  });

  it("enforces test_run status check", () => {
    migrate(db);
    db.prepare("INSERT INTO sessions(id, tool) VALUES ('s1','claude')").run();
    expect(() => db.prepare("INSERT INTO test_runs(session_id, command, status) VALUES ('s1','npm test','bogus')").run()).toThrow();
    db.prepare("INSERT INTO test_runs(session_id, command, status) VALUES ('s1','npm test','pass')").run();
  });
});
