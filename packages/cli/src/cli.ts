#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import Database from "better-sqlite3";
import { CORE_VERSION, migrate, search, getTimeline, repoPrimer, usageSummary, resumeCommand, ingestTranscript, extractDiffs, extractTestRuns, linkCommits, linkGitDiffs } from "@session-ledger/core";

function dbPath(flag?: string): string {
  if (flag) return flag;
  const env = process.env.SESSION_LEDGER_DB;
  if (env) return env;
  const dir = join(homedir(), ".session-ledger");
  mkdirSync(dir, { recursive: true });
  return join(dir, "ledger.db");
}

function openDb(flag?: string): Database.Database {
  const db = new Database(dbPath(flag));
  migrate(db);
  return db;
}

function fmtTime(epoch: number | null): string {
  if (epoch === null) return "—";
  return new Date(epoch * 1000).toISOString();
}

function cmdIngest(args: string[]): number {
  let dbFlag: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--db") { dbFlag = args[i + 1]; if (!dbFlag) { console.error("--db requires a path"); return 2; } i++; }
    else rest.push(args[i]);
  }
  const transcript = rest[0];
  if (!transcript || rest.length > 1) { console.error("usage: session-ledger ingest <transcript> [--db <path>]"); return 2; }
  let db: Database.Database;
  try { db = openDb(dbFlag); } catch (e: any) { console.error(`Cannot open database: ${e.message}`); return 1; }
  try {
    let r;
    try { r = ingestTranscript(db, transcript); } catch (e: any) { console.error(`Ingest failed: ${e.message}`); return 1; }
    extractDiffs(db, r.sessionId, transcript);
    extractTestRuns(db, r.sessionId, transcript);
    linkCommits(db, r.sessionId);
    linkGitDiffs(db, r.sessionId);
    console.log(`Ingested session ${r.sessionId} (${r.created ? "created" : "updated"}): ${r.prompts} prompts`);
    return 0;
  } finally { db.close(); }
}

function cmdSearch(args: string[]): number {
  const query = args.join(" ").trim();
  if (!query) { console.error("usage: session-ledger search <query>"); return 2; }
  const db = openDb();
  try {
    const results = search(db, query, 20);
    if (results.length === 0) { console.error("No matches."); return 1; }
    for (const r of results) {
      console.log(`[${r.source}] session=${r.session_id} ref=${r.ref_id} score=${r.score.toFixed(2)}`);
      console.log(`  ${r.snippet.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    return 0;
  } finally { db.close(); }
}

function cmdShow(args: string[]): number {
  const id = args[0];
  if (!id) { console.error("usage: session-ledger show <session-id>"); return 2; }
  const db = openDb();
  try {
    const t = getTimeline(db, id);
    if (!t) { console.error(`Session not found: ${id}`); return 1; }
    const s = t.session;
    console.log(`Session ${s.id}`);
    console.log(`  tool: ${s.tool}   model: ${s.model ?? "—"}   repo: ${s.project_path ?? "—"}`);
    console.log(`  started: ${fmtTime(s.started_at)}   ended: ${fmtTime(s.ended_at)}`);
    console.log(`  events: ${t.events.length}`);
    for (const e of t.events) {
      const status = e.status ? ` [${e.status.toUpperCase()}]` : "";
      console.log(`  ${fmtTime(e.created_at)}  ${e.kind.padEnd(8)}${status}  ${e.text.replace(/\s+/g, " ").slice(0, 160)}`);
    }
    return 0;
  } finally { db.close(); }
}

function cmdPrimer(args: string[]): number {
  const repo = args[0];
  if (!repo) { console.error("usage: session-ledger primer <repo-path> [--days N]"); return 2; }
  let days = 7;
  const di = args.indexOf("--days");
  if (di >= 0) { days = parseInt(args[di + 1] ?? "", 10); if (!Number.isFinite(days) || days <= 0) { console.error("invalid --days"); return 2; } }
  if (!existsSync(repo) || !statSync(repo).isDirectory()) { console.error(`Not a directory: ${repo}`); return 2; }
  try { execFileSync("git", ["-C", repo, "rev-parse", "--git-dir"], { stdio: "ignore" }); }
  catch { console.error(`Not a git repository: ${repo}`); return 2; }
  const db = openDb();
  try {
    const r = repoPrimer(db, repo, days);
    console.log(`Primer for ${r.repo} (last ${days}d, since ${fmtTime(r.since)})`);
    console.log(`  sessions: ${r.sessions.length}   prompts: ${r.total_prompts}   commits: ${r.total_commits}`);
    for (const s of r.sessions) {
      console.log(`\n  ${s.id}  (${s.tool})  ${fmtTime(s.started_at)} → ${fmtTime(s.ended_at)}  prompts=${s.prompt_count}`);
      for (const c of s.commits) console.log(`    ${c.sha.slice(0, 8)}  ${c.message}`);
    }
    if (r.sessions.length === 0) { console.error("No sessions found for this repo in the window."); return 1; }
    return 0;
  } finally { db.close(); }
}

function cmdResume(args: string[]): number {
  const id = args[0];
  if (!id) { console.error("usage: session-ledger resume <session-id>"); return 2; }
  const db = openDb();
  try {
    const r = resumeCommand(db, id);
    if (!r) { console.error(`Session not found: ${id}`); return 1; }
    console.log(r.command);
    return 0;
  } finally { db.close(); }
}

function cmdUsage(): number {
  const db = openDb();
  try {
    const r = usageSummary(db);
    console.log(`Usage summary: ${r.total_sessions} sessions, ${r.total_prompts} prompts, est. cost $${r.total_estimated_cost_usd.toFixed(4)}`);
    const fmt = (label: string, buckets: typeof r.by_tool) => {
      console.log(`\n  by ${label}:`);
      for (const b of buckets) {
        const cost = b.estimated_cost_usd === null ? "—" : `$${b.estimated_cost_usd.toFixed(4)}`;
        console.log(`    ${b.key}  sessions=${b.sessions} prompts=${b.prompts} in=${b.estimated_input_tokens} out=${b.estimated_output_tokens} cost=${cost}`);
      }
    };
    fmt("tool", r.by_tool);
    fmt("model", r.by_model);
    fmt("project", r.by_project);
    return 0;
  } finally { db.close(); }
}

const args = process.argv.slice(2);
const cmd = args[0];
let code = 0;
if (cmd === "--version" || cmd === "-v") {
  console.log(CORE_VERSION);
} else if (cmd === "ingest") {
  code = cmdIngest(args.slice(1));
} else if (cmd === "search") {
  code = cmdSearch(args.slice(1));
} else if (cmd === "show") {
  code = cmdShow(args.slice(1));
} else if (cmd === "resume") {
  code = cmdResume(args.slice(1));
} else if (cmd === "usage") {
  code = cmdUsage();
} else if (cmd === "primer") {
  code = cmdPrimer(args.slice(1));
} else if (cmd === "help" || cmd === "--help" || cmd === "-h" || !cmd) {
  console.log(`session-ledger ${CORE_VERSION} — commands: ingest <transcript> [--db <path>], search <query>, show <id>, resume <id>, primer <repo> [--days N], usage`);
} else {
  console.error(`Unknown command: ${cmd}`);
  code = 2;
}
process.exit(code);
