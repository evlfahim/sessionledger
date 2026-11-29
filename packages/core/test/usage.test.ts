import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { migrate, usageSummary } from "../src/index.js";

describe("usage summary", () => {
  let db: Database.Database;
  beforeEach(() => { db = new Database(":memory:"); migrate(db); });
  afterEach(() => db.close());

  it("aggregates per tool/model/project with cost", () => {
    db.prepare("INSERT INTO sessions(id, tool, model, project_path) VALUES ('s1','claude','claude-sonnet-4','/repo')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text, reply_text) VALUES ('s1',0,'hello world','reply text here')").run();
    db.prepare("INSERT INTO sessions(id, tool, model, project_path) VALUES ('s2','codex','gpt-4o','/repo2')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text, reply_text) VALUES ('s2',0,'another prompt','another reply')").run();
    const r = usageSummary(db);
    expect(r.total_sessions).toBe(2);
    expect(r.total_prompts).toBe(2);
    expect(r.by_tool.map(b => b.key).sort()).toEqual(["claude", "codex"]);
    expect(r.by_model.map(b => b.key).sort()).toEqual(["claude-sonnet-4", "gpt-4o"]);
    expect(r.by_project.map(b => b.key).sort()).toEqual(["/repo", "/repo2"]);
    const sonnet = r.by_model.find(b => b.key === "claude-sonnet-4")!;
    expect(sonnet.estimated_cost_usd).toBeGreaterThan(0);
    expect(r.total_estimated_cost_usd).toBeGreaterThan(0);
  });

  it("returns null cost for unknown models", () => {
    db.prepare("INSERT INTO sessions(id, tool, model, project_path) VALUES ('s1','claude','unknown-model','/repo')").run();
    db.prepare("INSERT INTO prompts(session_id, seq, prompt_text, reply_text) VALUES ('s1',0,'hi','there')").run();
    const r = usageSummary(db);
    expect(r.by_model[0].estimated_cost_usd).toBeNull();
    expect(r.total_estimated_cost_usd).toBe(0);
  });
});
