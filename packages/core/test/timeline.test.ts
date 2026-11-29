import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { migrate, ingestTranscript, extractDiffs, extractTestRuns, getTimeline } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

describe("timeline query API", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  it("returns ordered events with linkage and status", () => {
    const r = ingestTranscript(db, fixture);
    extractDiffs(db, r.sessionId, fixture);
    extractTestRuns(db, r.sessionId, fixture);
    const tl = getTimeline(db, r.sessionId);
    expect(tl).not.toBeNull();
    expect(tl!.session.id).toBe(r.sessionId);
    const kinds = tl!.events.map((e) => e.kind);
    // prompts first, then diffs/test runs interleaved by time
    expect(kinds[0]).toBe("prompt");
    expect(kinds.filter((k) => k === "prompt").length).toBe(2);
    expect(kinds.filter((k) => k === "diff").length).toBe(2);
    expect(kinds.filter((k) => k === "test_run").length).toBe(2);
    // ordering by created_at
    const times = tl!.events.map((e) => e.created_at ?? Infinity);
    const sorted = [...times].sort((a, b) => a - b);
    expect(times).toEqual(sorted);
    // test_run events carry status
    const runs = tl!.events.filter((e) => e.kind === "test_run");
    expect(runs.map((e) => e.status)).toEqual(["fail", "pass"]);
    // linkage: diffs/runs reference a prompt_id
    const promptIds = new Set(tl!.events.filter((e) => e.kind === "prompt").map((e) => e.id));
    for (const e of tl!.events) {
      if (e.kind === "diff" || e.kind === "test_run") {
        expect(e.prompt_id).not.toBeNull();
        expect(promptIds.has(e.prompt_id!)).toBe(true);
      }
    }
  });

  it("returns null for unknown session", () => {
    expect(getTimeline(db, "nope")).toBeNull();
  });
});
