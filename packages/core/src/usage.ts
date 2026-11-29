import type Database from "better-sqlite3";

/** Static pricing table (USD per 1M tokens). Unknown models get null cost. */
export const PRICING: Record<string, { input: number; output: number }> = {
  "claude-sonnet-4": { input: 3, output: 15 },
  "claude-opus-4": { input: 15, output: 75 },
  "claude-haiku-4": { input: 0.8, output: 4 },
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
};

export interface UsageBucket {
  key: string;
  sessions: number;
  prompts: number;
  estimated_input_tokens: number;
  estimated_output_tokens: number;
  estimated_cost_usd: number | null;
}

export interface UsageSummary {
  total_sessions: number;
  total_prompts: number;
  total_estimated_cost_usd: number;
  by_tool: UsageBucket[];
  by_model: UsageBucket[];
  by_project: UsageBucket[];
}

function estimateTokens(text: string | null): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function costFor(model: string | null, input: number, output: number): number | null {
  if (!model) return null;
  const p = PRICING[model];
  if (!p) return null;
  return (input / 1e6) * p.input + (output / 1e6) * p.output;
}

interface SessionRow { id: string; tool: string; model: string | null; project_path: string | null }

/** Usage/cost summary per tool, model and project. */
export function usageSummary(db: Database.Database): UsageSummary {
  const sessions = db.prepare("SELECT id, tool, model, project_path FROM sessions").all() as SessionRow[];
  const prompts = db.prepare("SELECT session_id, prompt_text, reply_text FROM prompts").all() as
    { session_id: string; prompt_text: string; reply_text: string | null }[];

  const bySession = new Map<string, typeof prompts>();
  for (const p of prompts) {
    const arr = bySession.get(p.session_id) ?? [];
    arr.push(p);
    bySession.set(p.session_id, arr);
  }

  interface SessionUsage { session: SessionRow; input: number; output: number; cost: number | null; prompts: number }
  const perSession: SessionUsage[] = sessions.map((s) => {
    const rows = bySession.get(s.id) ?? [];
    let input = 0, output = 0;
    for (const r of rows) { input += estimateTokens(r.prompt_text); output += estimateTokens(r.reply_text); }
    return { session: s, input, output, cost: costFor(s.model, input, output), prompts: rows.length };
  });

  function aggregate(keyFn: (s: SessionRow) => string): UsageBucket[] {
    const groups = new Map<string, SessionUsage[]>();
    for (const u of perSession) {
      const key = keyFn(u.session);
      const arr = groups.get(key) ?? [];
      arr.push(u);
      groups.set(key, arr);
    }
    const out: UsageBucket[] = [];
    for (const [key, arr] of groups) {
      const input = arr.reduce((a, u) => a + u.input, 0);
      const output = arr.reduce((a, u) => a + u.output, 0);
      const costs = arr.map((u) => u.cost);
      const allKnown = costs.every((c) => c !== null);
      out.push({
        key,
        sessions: arr.length,
        prompts: arr.reduce((a, u) => a + u.prompts, 0),
        estimated_input_tokens: input,
        estimated_output_tokens: output,
        estimated_cost_usd: allKnown ? costs.reduce((a, c) => a + (c ?? 0), 0) : null,
      });
    }
    return out.sort((a, b) => b.prompts - a.prompts);
  }

  const byTool = aggregate((s) => s.tool);
  const byModel = aggregate((s) => s.model ?? "unknown");
  const byProject = aggregate((s) => s.project_path ?? "unknown");

  let totalCost = 0;
  for (const u of perSession) if (u.cost !== null) totalCost += u.cost;

  return {
    total_sessions: sessions.length,
    total_prompts: prompts.length,
    total_estimated_cost_usd: totalCost,
    by_tool: byTool,
    by_model: byModel,
    by_project: byProject,
  };
}
