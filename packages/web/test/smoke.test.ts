import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate, ingestTranscript, extractDiffs, extractTestRuns } from "@session-ledger/core";
import { appInfo, start } from "../src/index.js";

const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "core", "test", "fixtures", "sample-transcript.jsonl");

describe("web scaffold", () => {
  it("reports core version", () => {
    expect(appInfo().coreVersion).toBe("0.1.0");
  });
});

describe("web server smoke", () => {
  let tmp: string;
  let dbPath: string;
  let server: import("node:http").Server;
  let port: number;
  let db: Database.Database;

  beforeEach(async () => {
    tmp = mkdtempSync(join(tmpdir(), "sl-web-"));
    dbPath = join(tmp, "ledger.db");
    db = new Database(dbPath);
    migrate(db);
    const r = ingestTranscript(db, fixture);
    extractDiffs(db, r.sessionId, fixture);
    extractTestRuns(db, r.sessionId, fixture);
    db.close();
    const started = await start({ port: 0, dbPath });
    server = started.server; port = started.port; db = started.db;
  });

  afterEach(async () => {
    await new Promise((res) => server.close(res));
    db.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("serves the HTML page", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("SessionLedger");
  });

  it("serves sessions, timeline and search", async () => {
    const sessions = await (await fetch(`http://127.0.0.1:${port}/api/sessions`)).json() as { id: string }[];
    expect(sessions.length).toBe(1);
    const id = sessions[0].id;
    const tl = await (await fetch(`http://127.0.0.1:${port}/api/sessions/${encodeURIComponent(id)}/timeline`)).json() as { session: { id: string }; events: unknown[] };
    expect(tl.session.id).toBe(id);
    expect(tl.events.length).toBeGreaterThan(0);
    const hits = await (await fetch(`http://127.0.0.1:${port}/api/search?q=hello`)).json() as unknown[];
    expect(hits.length).toBeGreaterThan(0);
    const repos = await (await fetch(`http://127.0.0.1:${port}/api/repos`)).json() as string[];
    expect(repos).toContain("/tmp/demo-repo");
  });
});
