import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { migrate, repoPrimer } from "../src/index.js";

describe("repo primer", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  it("aggregates sessions, prompts and commits for a repo", () => {
    const now = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO sessions(id, tool, project_path, started_at, ended_at) VALUES ('s1','claude','/repo',?,?)").run(now - 100, now - 50);
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text, created_at) VALUES ('s1',0,'p1',?)").run(now - 90);
    db.prepare("INSERT INTO commits(session_id, sha, message, committed_at) VALUES ('s1','abc123','msg',?)").run(now - 80);
    const r = repoPrimer(db, "/repo", 7, now);
    expect(r.sessions).toHaveLength(1);
    expect(r.total_prompts).toBe(1);
    expect(r.total_commits).toBe(1);
    expect(r.sessions[0].commits[0].message).toBe("msg");
  });

  it("excludes sessions outside the window", () => {
    const now = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO sessions(id, tool, project_path, started_at, ended_at) VALUES ('s1','claude','/repo',?,?)").run(now - 30 * 86400, now - 29 * 86400);
    const r = repoPrimer(db, "/repo", 7, now);
    expect(r.sessions).toHaveLength(0);
  });
});
