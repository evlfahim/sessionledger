import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, ingestTranscript, linkCommits, extractDiffs, linkGitDiffs } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

describe("diff extraction", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  it("extracts file diffs from transcript tool calls and links to prompts", () => {
    const r = ingestTranscript(db, fixture);
    const n = extractDiffs(db, r.sessionId, fixture);
    expect(n).toBe(2);
    const diffs = db.prepare("SELECT * FROM diffs WHERE session_id = ? ORDER BY id").all(r.sessionId) as Record<string, unknown>[];
    expect(diffs[0].file_path).toBe("/tmp/demo-repo/hello.ts");
    expect(diffs[0].status).toBe("modified");
    expect(diffs[1].file_path).toBe("/tmp/demo-repo/hello.test.ts");
    expect(diffs[1].status).toBe("added");
    // first diff attaches to first prompt
    const prompts = db.prepare("SELECT id, seq FROM prompts WHERE session_id = ? ORDER BY seq").all(r.sessionId) as { id: number }[];
    expect(diffs[0].prompt_id).toBe(prompts[0].id);
    expect(diffs[1].prompt_id).toBe(prompts[1].id);
  });

  it("links git-changed files to prompts via commits", () => {
    const repo = mkdtempSync(join(tmpdir(), "sl-diff-repo-"));
    try {
      const git = (args: string[], env?: NodeJS.ProcessEnv) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", env: env ?? process.env });
      git(["init", "-q"]);
      git(["config", "user.email", "t@e.com"]); git(["config", "user.name", "T"]);
      const env = { ...process.env, GIT_AUTHOR_DATE: "2026-11-29T10:00:30Z", GIT_COMMITTER_DATE: "2026-11-29T10:00:30Z" };
      writeFileSync(join(repo, "a.txt"), "a\n");
      git(["add", "."], env); git(["commit", "-q", "-m", "add a"], env);
      const lines = readFileSync(fixture, "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
        const o = JSON.parse(l); o.cwd = repo; return JSON.stringify(o);
      });
      const tmp = join(repo, "t.jsonl");
      writeFileSync(tmp, lines.join("\n") + "\n");
      const r = ingestTranscript(db, tmp);
      linkCommits(db, r.sessionId);
      const added = linkGitDiffs(db, r.sessionId);
      expect(added).toBeGreaterThan(0);
      const diffs = db.prepare("SELECT * FROM diffs WHERE session_id = ?").all(r.sessionId) as Record<string, unknown>[];
      expect(diffs.some((d) => d.file_path === "a.txt")).toBe(true);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  });
});
