import type Database from "better-sqlite3";

export interface PrimerCommit {
  sha: string;
  message: string;
  committed_at: number | null;
  session_id: string;
}

export interface PrimerSession {
  id: string;
  tool: string;
  started_at: number | null;
  ended_at: number | null;
  prompt_count: number;
  commits: PrimerCommit[];
}

export interface PrimerResult {
  repo: string;
  since: number;
  sessions: PrimerSession[];
  total_commits: number;
  total_prompts: number;
}

/** Repo-scoped context primer: what happened in this repo within the window. */
export function repoPrimer(db: Database.Database, repoPath: string, days = 7, now = Math.floor(Date.now() / 1000)): PrimerResult {
  const since = now - days * 86400;
  const sessions = db.prepare(
    "SELECT id, tool, started_at, ended_at FROM sessions WHERE project_path = ? AND (ended_at IS NULL OR ended_at >= ?) ORDER BY started_at DESC"
  ).all(repoPath, since) as { id: string; tool: string; started_at: number | null; ended_at: number | null }[];

  const out: PrimerSession[] = [];
  let totalCommits = 0;
  let totalPrompts = 0;
  for (const s of sessions) {
    const promptCount = (db.prepare("SELECT COUNT(*) AS n FROM prompts WHERE session_id = ?").get(s.id) as { n: number }).n;
    const commits = db.prepare(
      "SELECT sha, message, committed_at, session_id FROM commits WHERE session_id = ? AND (committed_at IS NULL OR committed_at >= ?) ORDER BY committed_at DESC"
    ).all(s.id, since) as PrimerCommit[];
    totalCommits += commits.length;
    totalPrompts += promptCount;
    out.push({ id: s.id, tool: s.tool, started_at: s.started_at, ended_at: s.ended_at, prompt_count: promptCount, commits });
  }
  return { repo: repoPath, since, sessions: out, total_commits: totalCommits, total_prompts: totalPrompts };
}
