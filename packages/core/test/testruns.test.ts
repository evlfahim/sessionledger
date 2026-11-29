import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { migrate, ingestTranscript, extractTestRuns } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

describe("test-run capture", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  it("extracts test runs with pass/fail status and links to prompts", () => {
    const r = ingestTranscript(db, fixture);
    const n = extractTestRuns(db, r.sessionId, fixture);
    expect(n).toBe(2);
    const runs = db.prepare("SELECT * FROM test_runs WHERE session_id = ? ORDER BY id").all(r.sessionId) as Record<string, unknown>[];
    expect(runs[0].command).toBe("npm test");
    expect(runs[0].status).toBe("fail");
    expect(runs[0].exit_code).toBe(1);
    expect(String(runs[0].output)).toContain("1 failed");
    expect(runs[1].status).toBe("pass");
    expect(runs[1].exit_code).toBe(0);
    const prompts = db.prepare("SELECT id, seq FROM prompts WHERE session_id = ? ORDER BY seq").all(r.sessionId) as { id: number }[];
    expect(runs[0].prompt_id).toBe(prompts[0].id);
    expect(runs[1].prompt_id).toBe(prompts[1].id);
  });

  it("is idempotent", () => {
    const r = ingestTranscript(db, fixture);
    extractTestRuns(db, r.sessionId, fixture);
    extractTestRuns(db, r.sessionId, fixture);
    expect((db.prepare("SELECT COUNT(*) c FROM test_runs WHERE session_id = ?").get(r.sessionId) as { c: number }).c).toBe(2);
  });
});
