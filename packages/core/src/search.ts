import type Database from "better-sqlite3";

export interface SearchResult {
  source: "prompt" | "diff" | "test_run" | "commit";
  session_id: string;
  ref_id: number;
  snippet: string;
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

function sanitizeQuery(q: string): string {
  const terms = q.split(/\s+/).map((t) => t.replace(/[^\w.-]/g, "")).filter(Boolean);
  return terms.map((t) => `"${t}"`).join(" OR ");
}

/** Full-text search across prompts, diffs, test output and commit messages. Ranked by bm25. */
export function search(db: Database.Database, query: string, limit = 20): SearchResult[] {
  const q = sanitizeQuery(query);
  if (!q) return [];
  rebuildSearchIndex(db);
  const rows = db.prepare(`
    SELECT source, session_id, ref_id,
      snippet(search_fts, 3, '[', ']', '…', 12) AS snippet,
      bm25(search_fts) AS score
    FROM search_fts
    WHERE search_fts MATCH ?
    ORDER BY score ASC
    LIMIT ?
  `).all(q, limit) as { source: SearchResult["source"]; session_id: string; ref_id: number; snippet: string; score: number }[];
  return rows;
}
