import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type Database from "better-sqlite3";
import { syncSessionFts } from "./search.js";

interface TranscriptLine {
  type?: string;
  timestamp?: string;
  message?: { role?: string; content?: unknown };
}

function tsToEpoch(ts: string | undefined): number | null {
  if (!ts) return null;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? null : Math.floor(t / 1000);
}

function toolUses(content: unknown): { name: string; input: Record<string, unknown> }[] {
  if (!Array.isArray(content)) return [];
  const out: { name: string; input: Record<string, unknown> }[] = [];
  for (const c of content) {
    if (c && typeof c === "object" && (c as { type?: string }).type === "tool_use") {
      const o = c as { name?: string; input?: Record<string, unknown> };
      out.push({ name: o.name ?? "", input: o.input ?? {} });
    }
  }
  return out;
}

function filePathOf(name: string, input: Record<string, unknown>): string | null {
  if (name === "Edit" || name === "Write" || name === "MultiEdit" || name === "NotebookEdit") {
    const p = input.file_path ?? input.path;
    return typeof p === "string" ? p : null;
  }
  if (name === "Bash") return null;
  const p = input.file_path ?? input.path ?? input.filePath;
  return typeof p === "string" ? p : null;
}

/** Extract file diffs from transcript tool calls and attach to prompts. Idempotent. */
export function extractDiffs(db: Database.Database, sessionId: string, transcriptPath: string): number {
  const raw = readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);

  const prompts = db.prepare("SELECT id, seq, created_at FROM prompts WHERE session_id = ? ORDER BY seq").all(sessionId) as
    { id: number; seq: number; created_at: number | null }[];

  const rows: { prompt_id: number | null; file_path: string; status: string; created_at: number | null }[] = [];
  let currentPromptId: number | null = null;
  let currentSeq = -1;

  for (const line of lines) {
    let obj: TranscriptLine;
    try { obj = JSON.parse(line) as TranscriptLine; } catch { continue; }
    const ts = tsToEpoch(obj.timestamp);
    if (obj.type === "user" && obj.message?.role === "user") {
      // find prompt matching this timestamp (nearest)
      let best: { id: number; seq: number; created_at: number | null } | null = null;
      for (const p of prompts) {
        if (p.created_at !== null && ts !== null && Math.abs(p.created_at - ts) <= 2) { best = p; break; }
      }
      if (best) { currentPromptId = best.id; currentSeq = best.seq; }
      else {
        // fallback: latest prompt with seq <= currentSeq+1
        const next = prompts.find((p) => p.seq > currentSeq);
        if (next) { currentPromptId = next.id; currentSeq = next.seq; }
      }
      continue;
    }
    if (obj.type === "assistant" && obj.message?.role === "assistant") {
      for (const tu of toolUses(obj.message.content)) {
        const fp = filePathOf(tu.name, tu.input);
        if (!fp) continue;
        const status = tu.name === "Write" ? "added" : "modified";
        rows.push({ prompt_id: currentPromptId, file_path: fp, status, created_at: ts });
      }
    }
  }

  const tx = db.transaction(() => {
    db.prepare("DELETE FROM diffs WHERE session_id = ?").run(sessionId);
    const ins = db.prepare("INSERT INTO diffs(session_id, prompt_id, file_path, status, created_at) VALUES (?, ?, ?, ?, ?)");
    for (const r of rows) ins.run(sessionId, r.prompt_id, r.file_path, r.status, r.created_at);
  });
  tx();
  syncSessionFts(db, sessionId);
  return rows.length;
}

/** Attach files changed per linked commit to the commit's prompt (git diff linkage). */
export function linkGitDiffs(db: Database.Database, sessionId: string): number {
  const session = db.prepare("SELECT project_path FROM sessions WHERE id = ?").get(sessionId) as { project_path: string | null } | undefined;
  if (!session?.project_path) return 0;
  const commits = db.prepare("SELECT id, prompt_id, sha, repo_path FROM commits WHERE session_id = ?").all(sessionId) as
    { id: number; prompt_id: number | null; sha: string; repo_path: string | null }[];
  let added = 0;
  const ins = db.prepare("INSERT INTO diffs(session_id, prompt_id, file_path, status, created_at) VALUES (?, ?, ?, ?, ?)");
  const tx = db.transaction(() => {
    for (const c of commits) {
      const repo = c.repo_path ?? session.project_path!;
      let out: string;
      try {
        out = execFileSync("git", ["-C", repo, "show", "--name-only", "--format=", c.sha], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      } catch { continue; }
      for (const f of out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        // skip if already recorded from transcript tool calls
        const dup = db.prepare("SELECT id FROM diffs WHERE session_id = ? AND prompt_id IS ? AND file_path = ?").get(sessionId, c.prompt_id, f);
        if (dup) continue;
        ins.run(sessionId, c.prompt_id, f, "modified", null);
        added++;
      }
    }
  });
  tx();
  syncSessionFts(db, sessionId);
  return added;
}
