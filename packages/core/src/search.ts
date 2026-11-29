import type Database from "better-sqlite3";

export interface SearchResult {
  source: "prompt" | "diff" | "test_run" | "commit";
  session_id: string;
  ref_id: number;
  snippet: string;
  /** Normalized relevance score in (0, 1]; higher is better. */
  score: number;
}

/** (Re)build the FTS5 index from the current tables. */
export function rebuildSearchIndex(db: Database.Database): void {
  db.exec("DELETE FROM search_fts");
  const ins = db.prepare("INSERT INTO search_fts(source, session_id, ref_id, text) VALUES (?, ?, ?, ?)");
  const tx = db.transaction(() => {
    for (const r of db.prepare("SELECT id, session_id, prompt_text, reply_text FROM prompts").all() as { id: number; session_id: string; prompt_text: string; reply_text: string | null }[]) {
      ins.run("prompt", r.session_id, r.id, `${r.prompt_text}\n${r.reply_text ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, file_path, patch FROM diffs").all() as { id: number; session_id: string; file_path: string; patch: string | null }[]) {
      ins.run("diff", r.session_id, r.id, `${r.file_path}\n${r.patch ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, command, output FROM test_runs").all() as { id: number; session_id: string; command: string; output: string | null }[]) {
      ins.run("test_run", r.session_id, r.id, `${r.command}\n${r.output ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, message FROM commits").all() as { id: number; session_id: string; message: string }[]) {
      ins.run("commit", r.session_id, r.id, r.message);
    }
  });
  tx();
}


/** Remove and re-insert FTS rows for one session (incremental sync). */
export function syncSessionFts(db: Database.Database, sessionId: string): void {
  db.prepare("DELETE FROM search_fts WHERE session_id = ?").run(sessionId);
  const ins = db.prepare("INSERT INTO search_fts(source, session_id, ref_id, text) VALUES (?, ?, ?, ?)");
  const tx = db.transaction(() => {
    for (const r of db.prepare("SELECT id, session_id, prompt_text, reply_text FROM prompts WHERE session_id = ?").all(sessionId) as { id: number; session_id: string; prompt_text: string; reply_text: string | null }[]) {
      ins.run("prompt", r.session_id, r.id, `${r.prompt_text}\n${r.reply_text ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, file_path, patch FROM diffs WHERE session_id = ?").all(sessionId) as { id: number; session_id: string; file_path: string; patch: string | null }[]) {
      ins.run("diff", r.session_id, r.id, `${r.file_path}\n${r.patch ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, command, output FROM test_runs WHERE session_id = ?").all(sessionId) as { id: number; session_id: string; command: string; output: string | null }[]) {
      ins.run("test_run", r.session_id, r.id, `${r.command}\n${r.output ?? ""}`);
    }
    for (const r of db.prepare("SELECT id, session_id, message FROM commits WHERE session_id = ?").all(sessionId) as { id: number; session_id: string; message: string }[]) {
      ins.run("commit", r.session_id, r.id, r.message);
    }
  });
  tx();
}

/** Re-sync FTS rows for every session (used by migration/backfill). */
export function syncAllFts(db: Database.Database): void {
  const ids = (db.prepare("SELECT DISTINCT session_id FROM prompts UNION SELECT DISTINCT session_id FROM diffs UNION SELECT DISTINCT session_id FROM test_runs UNION SELECT DISTINCT session_id FROM commits").all() as { session_id: string }[]).map((r) => r.session_id);
  for (const id of ids) syncSessionFts(db, id);
}

function sanitizeQuery(q: string): string {
  const terms = q.split(/\s+/).map((t) => t.replace(/[^\w.-]/g, "")).filter(Boolean);
  return terms.map((t) => `"${t}"`).join(" OR ");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Normalize a raw bm25 score (negative, lower = better) into a 0..1 relevance score. */
export function normalizeScore(bm25: number): number {
  return 1 / (1 + Math.abs(bm25));
}

/**
 * Build a snippet around the first match, highlighting only whole-word matches
 * that are not inside a filename/path-like token (e.g. "hello.ts", "src/foo.ts").
 */
function makeSnippet(text: string, terms: string[], maxLen = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  if (terms.length === 0) return flat.slice(0, maxLen);
  const pattern = new RegExp(`\\b(${terms.map(escapeRegex).join("|")})\\b`, "gi");
  const matches = [...flat.matchAll(pattern)];
  if (matches.length === 0) return flat.slice(0, maxLen);
  const first = matches[0];
  const start = Math.max(0, first.index - 60);
  const end = Math.min(flat.length, first.index + first[0].length + 160);
  const window = flat.slice(start, end);
  let out = "";
  let last = 0;
  for (const m of window.matchAll(pattern)) {
    const mStart = m.index;
    const mEnd = mStart + m[0].length;
    const before = window.slice(0, mStart).match(/[\w./-]*$/)?.[0] ?? "";
    const after = window.slice(mEnd).match(/^[\w./-]*/)?.[0] ?? "";
    const token = before + m[0] + after;
    if (token.includes(".") || token.includes("/")) continue; // inside filename/path token
    out += window.slice(last, mStart) + "[" + m[0] + "]";
    last = mEnd;
  }
  out += window.slice(last);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < flat.length ? "…" : "";
  return (prefix + out + suffix).slice(0, maxLen + 4);
}

/** Full-text search across prompts, diffs, test output and commit messages. Ranked by bm25. */
export function search(db: Database.Database, query: string, limit = 20): SearchResult[] {
  const terms = query.split(/\s+/).map((t) => t.replace(/[^\w.-]/g, "")).filter(Boolean);
  const q = terms.map((t) => `"${t}"`).join(" OR ");
  if (!q) return [];
  const rows = db.prepare(`
    SELECT source, session_id, ref_id, text, bm25(search_fts) AS bm25
    FROM search_fts
    WHERE search_fts MATCH ?
    ORDER BY bm25 ASC
    LIMIT ?
  `).all(q, limit) as { source: SearchResult["source"]; session_id: string; ref_id: number; text: string; bm25: number }[];
  return rows.map((r) => ({
    source: r.source,
    session_id: r.session_id,
    ref_id: r.ref_id,
    snippet: makeSnippet(r.text, terms),
    score: normalizeScore(r.bm25),
  }));
}
