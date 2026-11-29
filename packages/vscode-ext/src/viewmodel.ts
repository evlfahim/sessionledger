import type Database from "better-sqlite3";
import { getTimeline, type SessionTimeline } from "@session-ledger/core";

export interface SessionSummary {
  id: string;
  tool: string;
  model: string | null;
  project_path: string | null;
  started_at: number | null;
  ended_at: number | null;
  prompt_count: number;
}

export function listSessions(db: Database.Database, repo?: string): SessionSummary[] {
  const sql = `SELECT s.id, s.tool, s.model, s.project_path, s.started_at, s.ended_at,
    (SELECT COUNT(*) FROM prompts p WHERE p.session_id = s.id) AS prompt_count
    FROM sessions s ${repo ? "WHERE s.project_path = ?" : ""} ORDER BY s.started_at DESC`;
  const rows = (repo ? db.prepare(sql).all(repo) : db.prepare(sql).all()) as SessionSummary[];
  return rows;
}

export function listRepos(db: Database.Database): string[] {
  const rows = db.prepare("SELECT DISTINCT project_path FROM sessions WHERE project_path IS NOT NULL ORDER BY project_path").all() as { project_path: string }[];
  return rows.map((r) => r.project_path);
}

export function timelineFor(db: Database.Database, sessionId: string): SessionTimeline | null {
  return getTimeline(db, sessionId);
}

export function formatTime(ts: number | null): string {
  if (ts === null) return "";
  const d = new Date(ts * 1000);
  return d.toLocaleString();
}

export function eventIcon(kind: string): string {
  switch (kind) {
    case "prompt": return "$";
    case "diff": return "~";
    case "test_run": return "✓";
    case "commit": return "#";
    default: return "•";
  }
}

export function statusClass(status: string | null): string {
  if (status === "pass") return "pass";
  if (status === "fail") return "fail";
  if (status === "pending") return "pending";
  return "neutral";
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderTimelineHtml(tl: SessionTimeline): string {
  const parts: string[] = [];
  parts.push(`<div class="session-head"><div class="session-id">${escapeHtml(tl.session.id)}</div><div class="session-meta">${escapeHtml(tl.session.tool)}${tl.session.model ? " · " + escapeHtml(tl.session.model) : ""}${tl.session.project_path ? " · " + escapeHtml(tl.session.project_path) : ""}</div></div>`);
  for (const e of tl.events) {
    const icon = eventIcon(e.kind);
    const badge = e.status ? `<span class="badge ${statusClass(e.status)}">${escapeHtml(e.status.toUpperCase())}</span>` : `<span class="badge kind">${escapeHtml(e.kind.toUpperCase())}</span>`;
    const time = formatTime(e.created_at);
    const text = escapeHtml(e.text);
    let detail = "";
    if (e.kind === "diff") {
      const patch = (e.detail as { patch?: string }).patch;
      if (patch) detail = `<pre class="patch">${escapeHtml(patch)}</pre>`;
    } else if (e.kind === "test_run") {
      const out = (e.detail as { output?: string }).output;
      if (out) detail = `<pre class="out">${escapeHtml(out)}</pre>`;
    } else if (e.kind === "commit") {
      const sha = (e.detail as { sha?: string }).sha;
      const author = (e.detail as { author?: string }).author;
      detail = `<div class="detail">${sha ? escapeHtml(sha.slice(0, 8)) : ""}${author ? " · " + escapeHtml(author) : ""}</div>`;
    }
    parts.push(`<div class="event"><div class="head"><span class="icon">${icon}</span>${badge}<span class="time">${escapeHtml(time)}</span></div><div class="text">${text}</div>${detail}</div>`);
  }
  return parts.join("\n");
}

export function renderSessionListHtml(sessions: SessionSummary[], activeId: string | null): string {
  if (sessions.length === 0) return `<div class="empty">No sessions yet.</div>`;
  return sessions.map((s) => {
    const active = s.id === activeId ? " active" : "";
    const repo = s.project_path ? s.project_path.split("/").filter(Boolean).pop() ?? s.project_path : "";
    return `<div class="session${active}" data-id="${escapeHtml(s.id)}"><div class="id">${escapeHtml(s.id)}</div><div class="meta">${escapeHtml(s.tool)} · ${s.prompt_count} prompts${repo ? " · " + escapeHtml(repo) : ""}</div></div>`;
  }).join("\n");
}
