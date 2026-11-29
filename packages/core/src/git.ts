import { execFileSync } from "node:child_process";
import type Database from "better-sqlite3";
import { syncSessionFts } from "./search.js";

export interface GitCommit {
  sha: string;
  message: string;
  author: string;
  committed_at: number;
}

function git(repoPath: string, args: string[]): string {
  return execFileSync("git", ["-C", repoPath, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/** List commits in [since, until] (epoch seconds) in repoPath. */
export function listCommits(repoPath: string, since: number | null, until: number | null): GitCommit[] {
  const args = ["log", "--no-merges", "--format=%H%x00%an%x00%at%x00%s"];
  if (since !== null) args.push(`--since=@${since}`);
  if (until !== null) args.push(`--until=@${until}`);
  let out: string;
  try {
    out = git(repoPath, args);
  } catch {
    return [];
  }
  const commits: GitCommit[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split("\x00");
    if (parts.length < 4) continue;
    commits.push({ sha: parts[0], author: parts[1], committed_at: Number(parts[2]), message: parts.slice(3).join("\x00") });
  }
  return commits;
}

/** Scan repo for commits in the session window and attach them to the nearest prior prompt. */
export function linkCommits(db: Database.Database, sessionId: string): number {
  const session = db.prepare("SELECT * FROM sessions WHERE id = ?").get(sessionId) as
    | { project_path: string | null; started_at: number | null; ended_at: number | null }
    | undefined;
  if (!session || !session.project_path) return 0;

  const commits = listCommits(session.project_path, session.started_at, session.ended_at);
  const prompts = db.prepare("SELECT id, seq, created_at FROM prompts WHERE session_id = ? ORDER BY seq").all(sessionId) as
    { id: number; seq: number; created_at: number | null }[];

  const tx = db.transaction(() => {
    db.prepare("DELETE FROM commits WHERE session_id = ?").run(sessionId);
    const ins = db.prepare("INSERT INTO commits(session_id, prompt_id, sha, message, author, repo_path, committed_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const c of commits) {
      // attach to latest prompt created at or before the commit time
      let promptId: number | null = null;
      for (const p of prompts) {
        if (p.created_at !== null && p.created_at <= c.committed_at) promptId = p.id;
      }
      ins.run(sessionId, promptId, c.sha, c.message, c.author, session.project_path, c.committed_at);
    }
  });
  tx();
  syncSessionFts(db, sessionId);
  return commits.length;
}
