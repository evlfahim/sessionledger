import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, ingestTranscript, linkCommits } from "../src/index.js";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sample-transcript.jsonl");

function git(repo: string, args: string[]) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
}

describe("git linkage", () => {
  let db: Database.Database;
  let repo: string;
  beforeEach(() => {
    db = new Database(":memory:"); migrate(db);
    repo = mkdtempSync(join(tmpdir(), "sl-repo-"));
    git(repo, ["init", "-q"]);
    git(repo, ["config", "user.email", "test@example.com"]);
    git(repo, ["config", "user.name", "Tester"]);
    const env = { ...process.env, GIT_AUTHOR_DATE: "2026-11-29T10:00:30Z", GIT_COMMITTER_DATE: "2026-11-29T10:00:30Z" };
    writeFileSync(join(repo, "a.txt"), "a\n");
    execFileSync("git", ["-C", repo, "add", "."], { env });
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "add hello function"], { env });
    const env2 = { ...process.env, GIT_AUTHOR_DATE: "2026-11-29T10:01:00Z", GIT_COMMITTER_DATE: "2026-11-29T10:01:00Z" };
    writeFileSync(join(repo, "b.txt"), "b\n");
    execFileSync("git", ["-C", repo, "add", "."], { env: env2 });
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "add test"], { env: env2 });
  });
  afterEach(() => { db.close(); rmSync(repo, { recursive: true, force: true }); });

  it("links commits in the session window to prompts", () => {
    // point session at fixture repo by ingesting a transcript with cwd=repo
    const { readFileSync, writeFileSync: w } = require("node:fs") as typeof import("node:fs");
    const lines = readFileSync(fixture, "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
      const o = JSON.parse(l); o.cwd = repo; return JSON.stringify(o);
    });
    const tmp = join(repo, "transcript.jsonl");
    w(tmp, lines.join("\n") + "\n");
    const r = ingestTranscript(db, tmp);
    const n = linkCommits(db, r.sessionId);
    expect(n).toBe(2);
    const commits = db.prepare("SELECT * FROM commits WHERE session_id = ? ORDER BY committed_at").all(r.sessionId) as Record<string, unknown>[];
    expect(commits).toHaveLength(2);
    expect(commits[0].message).toBe("add hello function");
    expect(commits[0].prompt_id).not.toBeNull();
    expect(commits[1].message).toBe("add test");
    // second commit should attach to second prompt
    const prompts = db.prepare("SELECT id, seq FROM prompts WHERE session_id = ? ORDER BY seq").all(r.sessionId) as { id: number }[];
    expect(commits[1].prompt_id).toBe(prompts[1].id);
  });
});
