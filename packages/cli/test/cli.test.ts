import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { migrate, ingestTranscript, extractDiffs, extractTestRuns, linkCommits, linkGitDiffs } from "@session-ledger/core";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "core", "test", "fixtures", "sample-transcript.jsonl");
const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");

describe("cli", () => {
  let tmp: string;
  let dbPath: string;
  let sessionId: string;
  let repo: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "sl-cli-"));
    dbPath = join(tmp, "ledger.db");
    repo = join(tmp, "repo");
    execFileSync("git", ["init", "-q", repo]);
    execFileSync("git", ["-C", repo, "config", "user.email", "t@e.com"]);
    execFileSync("git", ["-C", repo, "config", "user.name", "T"]);
    const env = { ...process.env, GIT_AUTHOR_DATE: "2026-11-29T10:00:30Z", GIT_COMMITTER_DATE: "2026-11-29T10:00:30Z" };
    writeFileSync(join(repo, "hello.ts"), "export function hello() {}\n");
    execFileSync("git", ["-C", repo, "add", "."], { env });
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "add hello function"], { env });
    const lines = readFileSync(fixture, "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
      const o = JSON.parse(l); o.cwd = repo; return JSON.stringify(o);
    });
    const tmpT = join(tmp, "t.jsonl");
    writeFileSync(tmpT, lines.join("\n") + "\n");
    const db = new Database(dbPath);
    migrate(db);
    const r = ingestTranscript(db, tmpT);
    extractDiffs(db, r.sessionId, tmpT);
    extractTestRuns(db, r.sessionId, tmpT);
    linkCommits(db, r.sessionId);
    linkGitDiffs(db, r.sessionId);
    sessionId = r.sessionId;
    db.close();
  });

  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  function run(...args: string[]): string {
    return execFileSync("node", [cli, ...args], { encoding: "utf8", env: { ...process.env, SESSION_LEDGER_DB: dbPath } });
  }

  it("search prints ranked matches", () => {
    const out = run("search", "hello");
    expect(out).toMatch(/\[prompt\]/);
    expect(out).toContain(sessionId);
  });

  it("show prints the timeline for a session", () => {
    const out = run("show", sessionId);
    expect(out).toContain(`Session ${sessionId}`);
    expect(out).toMatch(/prompt/);
    expect(out).toMatch(/events:/);
  });

  it("show exits 1 for unknown session", () => {
    let code = 0;
    try { run("show", "nope"); } catch (e: any) { code = e.status; }
    expect(code).toBe(1);
  });

  it("usage prints per-tool/model/project summary", () => {
    const out = run("usage");
    expect(out).toMatch(/Usage summary:/);
    expect(out).toMatch(/by tool:/);
    expect(out).toMatch(/by model:/);
    expect(out).toMatch(/by project:/);
    expect(out).toContain("claude");
  });

  it("primer prints repo summary with commits", () => {
    const out = run("primer", repo, "--days", "3650");
    expect(out).toContain(`Primer for ${repo}`);
    expect(out).toMatch(/commits:/);
    expect(out).toContain("add hello function");
  });
});

describe("cli resume", () => {
  it("prints the resume command", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-resume-"));
    try {
      const dbPath = join(tmp, "ledger.db");
      const lines = readFileSync(fixture, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { const o = JSON.parse(l); o.cwd = tmp; return JSON.stringify(o); });
      const tmpT = join(tmp, "t.jsonl"); writeFileSync(tmpT, lines.join("\n") + "\n");
      const db = new Database(dbPath);
      migrate(db);
      const r = ingestTranscript(db, tmpT);
      db.close();
      const out = execFileSync("node", [cli, "resume", r.sessionId], { encoding: "utf8", env: { ...process.env, SESSION_LEDGER_DB: dbPath } });
      expect(out.trim()).toBe(`claude --resume ${r.sessionId}`);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
});

describe("cli ingest", () => {
  it("ingests a transcript and prints summary", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-ingest-"));
    try {
      const dbPath = join(tmp, "ledger.db");
      const tmpT = join(tmp, "t.jsonl");
      writeFileSync(tmpT, readFileSync(fixture, "utf8"));
      const out = execFileSync("node", [cli, "ingest", tmpT, "--db", dbPath], { encoding: "utf8" });
      expect(out).toMatch(/Ingested session/);
      expect(out).toMatch(/prompts/);
      const db = new Database(dbPath);
      const s = db.prepare("SELECT COUNT(*) c FROM sessions").get() as { c: number };
      expect(s.c).toBe(1);
      db.close();
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it("exits 2 with usage when transcript missing", () => {
    let code = 0;
    try { execFileSync("node", [cli, "ingest"], { encoding: "utf8" }); } catch (e: any) { code = e.status; }
    expect(code).toBe(2);
  });

  it("exits 1 for a missing transcript file", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-ingest-"));
    try {
      let code = 0;
      try { execFileSync("node", [cli, "ingest", join(tmp, "nope.jsonl"), "--db", join(tmp, "d.db")], { encoding: "utf8" }); } catch (e: any) { code = e.status; }
      expect(code).toBe(1);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
});

describe("cli exit codes / empty results", () => {
  it("search exits 1 with no matches", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-empty-"));
    try {
      const dbPath = join(tmp, "ledger.db");
      const db = new Database(dbPath); migrate(db); db.close();
      let code = 0;
      try { execFileSync("node", [cli, "search", "zzzznothing"], { encoding: "utf8", env: { ...process.env, SESSION_LEDGER_DB: dbPath } }); } catch (e: any) { code = e.status; }
      expect(code).toBe(1);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it("primer exits 2 for nonexistent repo path", () => {
    let code = 0;
    try { execFileSync("node", [cli, "primer", "/nonexistent/path/xyz"], { encoding: "utf8" }); } catch (e: any) { code = e.status; }
    expect(code).toBe(2);
  });

  it("primer exits 2 for a non-git directory", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-nogit-"));
    try {
      let code = 0;
      try { execFileSync("node", [cli, "primer", tmp], { encoding: "utf8" }); } catch (e: any) { code = e.status; }
      expect(code).toBe(2);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it("primer exits 1 when no sessions in window", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sl-cli-nosess-"));
    try {
      const repo = join(tmp, "repo");
      execFileSync("git", ["init", "-q", repo]);
      const dbPath = join(tmp, "ledger.db");
      const db = new Database(dbPath); migrate(db); db.close();
      let code = 0;
      try { execFileSync("node", [cli, "primer", repo], { encoding: "utf8", env: { ...process.env, SESSION_LEDGER_DB: dbPath } }); } catch (e: any) { code = e.status; }
      expect(code).toBe(1);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
});
