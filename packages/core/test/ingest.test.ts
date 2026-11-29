import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { migrate, ingestTranscript } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

describe("transcript ingest", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });

  it("yields a session and prompt events from a sample transcript", () => {
    const result = ingestTranscript(db, fixture);
    expect(result.sessionId).toBe("sess-fixture-001");
    expect(result.prompts).toBe(2);
    expect(result.created).toBe(true);

    const session = db.prepare("SELECT * FROM sessions WHERE id = ?").get("sess-fixture-001") as Record<string, unknown>;
    expect(session.tool).toBe("claude");
    expect(session.model).toBe("claude-sonnet-4");
    expect(session.project_path).toBe("/tmp/demo-repo");
    expect(session.started_at).toBe(Math.floor(Date.parse("2026-11-29T10:00:00.000Z") / 1000));

    const prompts = db.prepare("SELECT * FROM prompts WHERE session_id = ? ORDER BY seq").all("sess-fixture-001") as Record<string, unknown>[];
    expect(prompts).toHaveLength(2);
    expect(prompts[0].prompt_text).toBe("Add a hello function");
    expect(prompts[0].reply_text).toBe("I'll add the hello function.");
    expect(prompts[1].prompt_text).toBe("Now add a test");
    expect(prompts[1].reply_text).toBe("Added the test.");
  });

  it("is idempotent (re-ingest replaces, not duplicates)", () => {
    ingestTranscript(db, fixture);
    const r2 = ingestTranscript(db, fixture);
    expect(r2.created).toBe(false);
    expect((db.prepare("SELECT COUNT(*) c FROM prompts").get() as { c: number }).c).toBe(2);
    expect((db.prepare("SELECT COUNT(*) c FROM sessions").get() as { c: number }).c).toBe(1);
  });
});
