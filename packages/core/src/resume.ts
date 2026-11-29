import type Database from "better-sqlite3";

export interface ResumeCommand {
  session_id: string;
  tool: string;
  command: string;
}

const RESUME_TEMPLATES: Record<string, (id: string) => string> = {
  claude: (id) => `claude --resume ${id}`,
  codex: (id) => `codex resume ${id}`,
  opencode: (id) => `opencode --session ${id}`,
};

export function resumeCommand(db: Database.Database, sessionId: string): ResumeCommand | null {
  const row = db.prepare("SELECT id, tool FROM sessions WHERE id = ?").get(sessionId) as { id: string; tool: string } | undefined;
  if (!row) return null;
  const tool = row.tool.toLowerCase();
  const tpl = RESUME_TEMPLATES[tool] ?? ((id: string) => `${tool} --resume ${id}`);
  return { session_id: row.id, tool: row.tool, command: tpl(row.id) };
}
