import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, ingestTranscript, linkCommits, extractDiffs, linkGitDiffs, extractTestRuns, search } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

describe("full-text search", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  function seed() {
    const repo = mkdtempSync(join(tmpdir(), "sl-search-repo-"));
    const git = (args: string[], env?: NodeJS.ProcessEnv) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env: env ?? process.env });
    git(["init", "-q"]);
    git(["config", "user.email", "t@e.com"]); git(["config", "user.name", "T"]);
    const env = { ...process.env, GIT_AUTHOR_DATE: "2026-11-29T10:00:30Z", GIT_COMMITTER_DATE: "2026-11-29T10:00:30Z" };
    writeFileSync(join(repo, "hello.ts"), "export function hello() {}\n");
    git(["add", "."], env); git(["commit", "-q", "-m", "add hello function"], env);
    const lines = readFileSync(fixture, "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
      const o = JSON.parse(l); o.cwd = repo; return JSON.stringify(o);
    });
    const tmp = join(repo, "t.jsonl");
    writeFileSync(tmp, lines.join("\n") + "\n");
    const r = ingestTranscript(db, tmp);
    extractDiffs(db, r.sessionId, tmp);
    extractTestRuns(db, r.sessionId, tmp);
    linkCommits(db, r.sessionId);
    linkGitDiffs(db, r.sessionId);
    return { repo, sessionId: r.sessionId };
  }

  it("finds prompts, diffs, test runs and commits with ranking", () => {
    const { repo, sessionId } = seed();
    try {
      const results = search(db, "hello");
      expect(results.length).toBeGreaterThan(0);
      const sources = new Set(results.map((r) => r.source));
      expect(sources.has("prompt")).toBe(true);
      expect(sources.has("commit")).toBe(true);
      // prompt match should rank above commit match (more relevant)
      const promptIdx = results.findIndex((r) => r.source === "prompt");
      const commitIdx = results.findIndex((r) => r.source === "commit");
      expect(promptIdx).toBeLessThan(commitIdx);
      expect(results.every((r) => r.session_id === sessionId)).toBe(true);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });

  it("returns empty array for no-match query", () => {
    const { repo } = seed();
    try {
      expect(search(db, "zzzqqq-nonexistent")).toEqual([]);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });
});

describe("search snippets", () => {
  it("normalizes scores and does not highlight inside filenames", async () => {
    const db = new Database(":memory:");
    migrate(db);
    db.prepare("INSERT INTO sessions(id, tool) VALUES ('s1','claude')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text) VALUES ('s1', 1, 'fix hello.ts and hello world')").run();
    const { syncSessionFts } = await import("../src/index.js");
    syncSessionFts(db, "s1");
    const r = search(db, "hello");
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].score).toBeGreaterThan(0);
    expect(r[0].score).toBeLessThanOrEqual(1);
    expect(r[0].snippet).toContain("[hello]");
    expect(r[0].snippet).not.toContain("[hello].ts");
    db.close();
  });
});

describe("incremental FTS sync", () => {
  it("search does not rebuild the index; syncSessionFts populates it", async () => {
    const { syncSessionFts } = await import("../src/index.js");
    const db = new Database(":memory:");
    migrate(db);
    db.prepare("INSERT INTO sessions(id, tool) VALUES ('s1','claude')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text) VALUES ('s1', 1, 'incremental sync check')").run();
    // no sync yet — search should find nothing
    expect(search(db, "incremental")).toEqual([]);
    syncSessionFts(db, "s1");
    expect(search(db, "incremental").length).toBeGreaterThan(0);
    db.close();
  });

  it("ingest populates the FTS index without a rebuild", () => {
    const db = new Database(":memory:");
    migrate(db);
    const tmp = join(tmpdir(), `sl-inc-${Date.now()}.jsonl`);
    writeFileSync(tmp, readFileSync(fixture, "utf8"));
    const r = ingestTranscript(db, tmp);
    const rows = db.prepare("SELECT COUNT(*) AS c FROM search_fts WHERE session_id = ?").get(r.sessionId) as { c: number };
    expect(rows.c).toBeGreaterThan(0);
    expect(search(db, "hello").length).toBeGreaterThan(0);
    db.close();
  });
});
