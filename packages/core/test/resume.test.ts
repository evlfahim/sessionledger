import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { migrate, resumeCommand } from "../src/index.js";

describe("resumeCommand", () => {
  let tmp: string; let db: Database.Database;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "sl-resume-"));
    db = new Database(join(tmp, "t.db"));
    migrate(db);
    const ins = db.prepare("INSERT INTO sessions(id, tool, model, project_path) VALUES (?, ?, ?, ?)");
    ins.run("sess-claude", "claude", "claude-sonnet", "/repo");
    ins.run("sess-codex", "codex", "gpt-5", "/repo");
    ins.run("sess-other", "aider", null, "/repo");
  });
  afterEach(() => { db.close(); rmSync(tmp, { recursive: true, force: true }); });

  it("generates claude resume command", () => {
    expect(resumeCommand(db, "sess-claude")?.command).toBe("claude --resume sess-claude");
  });
  it("generates codex resume command", () => {
    expect(resumeCommand(db, "sess-codex")?.command).toBe("codex resume sess-codex");
  });
  it("falls back to generic --resume for unknown tools", () => {
    expect(resumeCommand(db, "sess-other")?.command).toBe("aider --resume sess-other");
  });
  it("returns null for unknown session", () => {
    expect(resumeCommand(db, "nope")).toBeNull();
  });
});
