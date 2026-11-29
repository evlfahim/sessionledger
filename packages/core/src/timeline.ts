import type Database from "better-sqlite3";

export type TimelineEventKind = "prompt" | "diff" | "test_run" | "commit";

export interface TimelineEvent {
  kind: TimelineEventKind;
  id: number;
  session_id: string;
  prompt_id: number | null;
  created_at: number | null;
  status: "pass" | "fail" | "pending" | null;
  text: string;
  detail: Record<string, unknown>;
}

export interface SessionTimeline {
  session: {
    id: string;
    tool: string;
    model: string | null;
    project_path: string | null;
    started_at: number | null;
    ended_at: number | null;
  };
  events: TimelineEvent[];
}

const KIND_ORDER: Record<TimelineEventKind, number> = { prompt: 0, diff: 1, test_run: 2, commit: 3 };

/** Build the ordered timeline for a session: prompt → diff → test_run → commit. */
export function getTimeline(db: Database.Database, sessionId: string): SessionTimeline | null {
  const session = db.prepare("SELECT id, tool, model, project_path, started_at, ended_at FROM sessions WHERE id = ?").get(sessionId) as
    | SessionTimeline["session"]
    | undefined;
  if (!session) return null;

  const events: TimelineEvent[] = [];

  const prompts = db.prepare("SELECT id, seq, prompt_text, created_at FROM prompts WHERE session_id = ? ORDER BY seq").all(sessionId) as
    { id: number; seq: number; prompt_text: string; created_at: number | null }[];
  for (const p of prompts) {
    events.push({ kind: "prompt", id: p.id, session_id: sessionId, prompt_id: p.id, created_at: p.created_at, status: null, text: p.prompt_text, detail: { seq: p.seq } });
  }

  const diffs = db.prepare("SELECT id, prompt_id, file_path, status, patch, created_at FROM diffs WHERE session_id = ?").all(sessionId) as
    { id: number; prompt_id: number | null; file_path: string; status: string; patch: string | null; created_at: number | null }[];
  for (const d of diffs) {
    events.push({ kind: "diff", id: d.id, session_id: sessionId, prompt_id: d.prompt_id, created_at: d.created_at, status: null, text: d.file_path, detail: { file_path: d.file_path, change_status: d.status, patch: d.patch } });
  }

  const runs = db.prepare("SELECT id, prompt_id, command, exit_code, output, status, created_at FROM test_runs WHERE session_id = ?").all(sessionId) as
    { id: number; prompt_id: number | null; command: string; exit_code: number | null; output: string | null; status: "pass" | "fail" | "pending"; created_at: number | null }[];
  for (const t of runs) {
    events.push({ kind: "test_run", id: t.id, session_id: sessionId, prompt_id: t.prompt_id, created_at: t.created_at, status: t.status, text: t.command, detail: { command: t.command, exit_code: t.exit_code, output: t.output } });
  }

  const commits = db.prepare("SELECT id, prompt_id, sha, message, author, committed_at FROM commits WHERE session_id = ?").all(sessionId) as
    { id: number; prompt_id: number | null; sha: string; message: string; author: string | null; committed_at: number | null }[];
  for (const c of commits) {
    events.push({ kind: "commit", id: c.id, session_id: sessionId, prompt_id: c.prompt_id, created_at: c.committed_at, status: null, text: c.message, detail: { sha: c.sha, author: c.author } });
  }

  events.sort((a, b) => {
    const ta = a.created_at ?? Number.MAX_SAFE_INTEGER;
    const tb = b.created_at ?? Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  });

  return { session, events };
}
