import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { migrate, ingestTranscript, extractDiffs, extractTestRuns } from "@session-ledger/core";
import { listSessions, listRepos, timelineFor, renderTimelineHtml, renderSessionListHtml, escapeHtml } from "../src/viewmodel.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "core", "test", "fixtures", "sample-transcript.jsonl");

describe("vscode-ext viewmodel", () => {
  let db: Database.Database;
  let sessionId: string;
  beforeEach(() => {
    db = new Database(":memory:");
    migrate(db);
    const r = ingestTranscript(db, fixture);
    extractDiffs(db, r.sessionId, fixture);
    extractTestRuns(db, r.sessionId, fixture);
    sessionId = r.sessionId;
  });
  afterEach(() => db.close());

  it("lists sessions and repos", () => {
    const sessions = listSessions(db);
    expect(sessions.length).toBe(1);
    expect(sessions[0].id).toBe(sessionId);
    expect(sessions[0].prompt_count).toBe(2);
    expect(listRepos(db)).toContain("/tmp/demo-repo");
  });

  it("renders timeline HTML with badges and events", () => {
    const tl = timelineFor(db, sessionId);
    expect(tl).not.toBeNull();
    const html = renderTimelineHtml(tl!);
    expect(html).toContain(sessionId);
    expect(html).toContain("FAIL");
    expect(html).toContain("PASS");
    expect(html).toContain("npm test");
  });

  it("renders session list with active marker", () => {
    const html = renderSessionListHtml(listSessions(db), sessionId);
    expect(html).toContain("active");
    expect(html).toContain(sessionId);
  });

  it("escapes HTML", () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });
});
