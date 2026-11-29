import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type Database from "better-sqlite3";
import { syncSessionFts } from "./search.js";

export interface IngestResult {
  sessionId: string;
  prompts: number;
  created: boolean;
}

interface TranscriptLine {
  type?: string;
  sessionId?: string;
  cwd?: string;
  timestamp?: string;
  message?: {
    role?: string;
    model?: string;
    content?: unknown;
  };
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        if (c && typeof c === "object" && (c as { type?: string }).type === "text") {
          return String((c as { text?: string }).text ?? "");
        }
        return "";
      })
      .join("\n")
      .trim();
  }
  return "";
}

function tsToEpoch(ts: string | undefined): number | null {
  if (!ts) return null;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? null : Math.floor(t / 1000);
}

/** Ingest a Claude Code JSONL transcript into the store. Idempotent per session. */
export function ingestTranscript(db: Database.Database, transcriptPath: string): IngestResult {
  const raw = readFileSync(transcriptPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);

  let sessionId: string | null = null;
  let tool = "claude";
  let model: string | null = null;
  let projectPath: string | null = null;
  let startedAt: number | null = null;
  let endedAt: number | null = null;

  const prompts: { seq: number; prompt_text: string; reply_text: string | null; created_at: number | null }[] = [];
  let pendingPrompt: { seq: number; prompt_text: string; created_at: number | null; reply_text: string | null } | null = null;
  let seq = 0;

  for (const line of lines) {
    let obj: TranscriptLine;
    try { obj = JSON.parse(line) as TranscriptLine; } catch { continue; }
    if (obj.sessionId && !sessionId) sessionId = obj.sessionId;
    if (obj.cwd) projectPath = obj.cwd;
    const ts = tsToEpoch(obj.timestamp);
    if (ts !== null) {
      startedAt = startedAt === null ? ts : Math.min(startedAt, ts);
      endedAt = endedAt === null ? ts : Math.max(endedAt, ts);
    }
    if (obj.type === "user" && obj.message?.role === "user") {
      const text = textOf(obj.message.content);
      if (!text) continue;
      if (pendingPrompt) prompts.push({ ...pendingPrompt, reply_text: null });
      pendingPrompt = { seq: seq++, prompt_text: text, created_at: ts, reply_text: null };
    } else if (obj.type === "assistant" && obj.message?.role === "assistant") {
      if (obj.message.model) model = obj.message.model;
      const text = textOf(obj.message.content);
      if (pendingPrompt && text) {
        pendingPrompt.reply_text = text;
        prompts.push({ ...pendingPrompt, reply_text: text });
        pendingPrompt = null;
      }
    }
  }
  if (pendingPrompt) prompts.push({ ...pendingPrompt, reply_text: null });

  if (!sessionId) sessionId = basename(transcriptPath, ".jsonl");
  const existing = db.prepare("SELECT id FROM sessions WHERE id = ?").get(sessionId) as { id: string } | undefined;
  const created = !existing;

  const tx = db.transaction(() => {
    if (existing) {
      db.prepare("DELETE FROM prompts WHERE session_id = ?").run(sessionId);
      db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
    }
    db.prepare(
      "INSERT INTO sessions(id, tool, model, project_path, transcript_path, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(sessionId, tool, model, projectPath, transcriptPath, startedAt, endedAt);
    const ins = db.prepare("INSERT INTO prompts(session_id, seq, prompt_text, reply_text, created_at) VALUES (?, ?, ?, ?, ?)");
    for (const p of prompts) ins.run(sessionId, p.seq, p.prompt_text, p.reply_text, p.created_at);
  });
  tx();
  syncSessionFts(db, sessionId);

  return { sessionId, prompts: prompts.length, created };
}
