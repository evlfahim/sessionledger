import { readFileSync } from "node:fs";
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

function toolResults(content: unknown): { text: string; isError: boolean }[] {
  if (!Array.isArray(content)) return [];
  const out: { text: string; isError: boolean }[] = [];
  for (const c of content) {
    if (c && typeof c === "object" && (c as { type?: string }).type === "tool_result") {
      const o = c as { content?: unknown; is_error?: boolean };
      let text = "";
      if (typeof o.content === "string") text = o.content;
      else if (Array.isArray(o.content)) {
        text = o.content.map((x) => (x && typeof x === "object" && (x as { type?: string }).type === "text" ? String((x as { text?: string }).text ?? "") : "")).join("\n");
      }
      out.push({ text, isError: Boolean(o.is_error) });
    }
  }
  return out;
}

const TEST_RE = /\b(test|jest|vitest|mocha|pytest|go test|cargo test|npm test|pnpm test|yarn test|bun test|rspec|dotnet test)\b/i;

/** Extract test runs from Bash tool calls + their tool_result output. Idempotent. */
export function extractTestRuns(db: Database.Database, sessionId: string, transcriptPath: string): number {
  const raw = readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);

  const prompts = db.prepare("SELECT id, seq, created_at FROM prompts WHERE session_id = ? ORDER BY seq").all(sessionId) as
    { id: number; seq: number; created_at: number | null }[];

  const rows: { prompt_id: number | null; command: string; output: string; status: "pass" | "fail" | "pending"; exit_code: number | null; created_at: number | null }[] = [];
  let currentPromptId: number | null = null;
  let currentSeq = -1;
  let pendingBash: { command: string; ts: number | null } | null = null;

  for (const line of lines) {
    let obj: TranscriptLine;
    try { obj = JSON.parse(line) as TranscriptLine; } catch { continue; }
    const ts = tsToEpoch(obj.timestamp);
    if (obj.type === "user" && obj.message?.role === "user") {
      const results = toolResults(obj.message.content);
      if (results.length > 0) {
        // tool_result user line — attach to pending bash
        if (pendingBash) {
          const r = results[0];
          const status = r.isError ? "fail" : "pass";
          rows.push({ prompt_id: currentPromptId, command: pendingBash.command, output: r.text, status, exit_code: r.isError ? 1 : 0, created_at: ts });
          pendingBash = null;
        }
        continue;
      }
      // real user prompt
      const text = typeof obj.message.content === "string" ? obj.message.content : "";
      if (!text) continue;
      let best: { id: number; seq: number } | null = null;
      for (const p of prompts) {
        if (p.created_at !== null && ts !== null && Math.abs(p.created_at - ts) <= 2) { best = p; break; }
      }
      if (best) { currentPromptId = best.id; currentSeq = best.seq; }
      else {
        const next = prompts.find((p) => p.seq > currentSeq);
        if (next) { currentPromptId = next.id; currentSeq = next.seq; }
      }
      continue;
    }
    if (obj.type === "assistant" && obj.message?.role === "assistant") {
      for (const tu of toolUses(obj.message.content)) {
        if (tu.name === "Bash") {
          const cmd = String(tu.input.command ?? "");
          if (cmd && TEST_RE.test(cmd)) pendingBash = { command: cmd, ts };
        }
      }
    }
  }
  if (pendingBash) {
    rows.push({ prompt_id: currentPromptId, command: pendingBash.command, output: "", status: "pending", exit_code: null, created_at: pendingBash.ts });
  }

  const tx = db.transaction(() => {
    db.prepare("DELETE FROM test_runs WHERE session_id = ?").run(sessionId);
    const ins = db.prepare("INSERT INTO test_runs(session_id, prompt_id, command, exit_code, output, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const r of rows) ins.run(sessionId, r.prompt_id, r.command, r.exit_code, r.output, r.status, r.created_at);
  });
  tx();
  syncSessionFts(db, sessionId);
  return rows.length;
}
