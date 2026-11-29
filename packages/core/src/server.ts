import { createServer as httpCreateServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type Database from "better-sqlite3";
import { getTimeline } from "./timeline.js";
import { search } from "./search.js";
import { repoPrimer } from "./primer.js";

export interface ServerOptions {
  port?: number;
  host?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(data) });
  res.end(data);
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(html) });
  res.end(html);
}

function listSessions(db: Database.Database, repo?: string) {
  const rows = (repo
    ? db.prepare("SELECT s.id, s.tool, s.model, s.project_path, s.started_at, s.ended_at, (SELECT COUNT(*) FROM prompts p WHERE p.session_id = s.id) AS prompt_count FROM sessions s WHERE s.project_path = ? ORDER BY s.started_at DESC").all(repo)
    : db.prepare("SELECT s.id, s.tool, s.model, s.project_path, s.started_at, s.ended_at, (SELECT COUNT(*) FROM prompts p WHERE p.session_id = s.id) AS prompt_count FROM sessions s ORDER BY s.started_at DESC").all()) as Record<string, unknown>[];
  return rows;
}

function listRepos(db: Database.Database): string[] {
  const rows = db.prepare("SELECT DISTINCT project_path FROM sessions WHERE project_path IS NOT NULL ORDER BY project_path").all() as { project_path: string }[];
  return rows.map((r) => r.project_path);
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SessionLedger</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0f1115;color:#e6e6e6}
header{padding:16px 20px;border-bottom:1px solid #262a33;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
h1{font-size:18px;margin:0;letter-spacing:.5px}
input[type=search]{flex:1;min-width:180px;padding:8px 10px;border-radius:6px;border:1px solid #333a47;background:#171a21;color:#eee}
select{padding:8px;border-radius:6px;border:1px solid #333a47;background:#171a21;color:#eee}
main{display:grid;grid-template-columns:320px 1fr;gap:0;min-height:calc(100vh - 60px)}
#sessions{border-right:1px solid #262a33;overflow-y:auto;max-height:calc(100vh - 60px)}
.session{padding:12px 14px;border-bottom:1px solid #1d212a;cursor:pointer}
.session:hover{background:#171a21}
.session.active{background:#1c2230;border-left:3px solid #6ea8fe}
.session .id{font-size:12px;color:#9aa4b2;word-break:break-all}
.session .meta{font-size:11px;color:#6b7482;margin-top:4px}
#timeline{padding:16px 20px;overflow-y:auto;max-height:calc(100vh - 60px)}
.event{padding:10px 12px;border:1px solid #232833;border-radius:8px;margin-bottom:10px;background:#14171d}
.event .head{display:flex;gap:8px;align-items:center;font-size:11px;color:#8b95a5;margin-bottom:6px}
.badge{padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;letter-spacing:.5px}
.badge.pass{background:#12351f;color:#4ade80;border:1px solid #1f5c33}
.badge.fail{background:#3a1518;color:#f87171;border:1px solid #6b2226}
.badge.pending{background:#332a12;color:#fbbf24;border:1px solid #5c4a1a}
.badge.kind{background:#1b2230;color:#6ea8fe;border:1px solid #2a3a55}
.event .text{font-size:13px;white-space:pre-wrap;word-break:break-word}
.event .detail{margin-top:6px;font-size:11px;color:#7d8797;white-space:pre-wrap;word-break:break-word}
.empty{color:#6b7482;padding:24px;text-align:center}
.search-hit{padding:8px 12px;border-bottom:1px solid #1d212a;cursor:pointer;font-size:12px}
.search-hit:hover{background:#171a21}
.search-hit .src{color:#6ea8fe;font-size:10px;text-transform:uppercase;letter-spacing:.5px}
</style></head><body>
<header>
  <h1>SessionLedger</h1>
  <input id="q" type="search" placeholder="Search prompts, diffs, tests, commits…">
  <select id="repo"><option value="">All repos</option></select>
</header>
<main>
  <div id="sessions"></div>
  <div id="timeline"><div class="empty">Select a session</div></div>
</main>
<script>
const $ = (s) => document.querySelector(s);
let currentSession = null;

async function api(path) { const r = await fetch(path); return r.json(); }

async function loadRepos() {
  const repos = await api('/api/repos');
  const sel = $('#repo');
  for (const r of repos) { const o = document.createElement('option'); o.value = r; o.textContent = r; sel.appendChild(o); }
}

async function loadSessions() {
  const repo = $('#repo').value;
  const url = repo ? '/api/sessions?repo=' + encodeURIComponent(repo) : '/api/sessions';
  const sessions = await api(url);
  const box = $('#sessions'); box.innerHTML = '';
  if (!sessions.length) { box.innerHTML = '<div class="empty">No sessions</div>'; return; }
  for (const s of sessions) {
    const d = document.createElement('div');
    d.className = 'session' + (s.id === currentSession ? ' active' : '');
    d.innerHTML = '<div class="id">' + esc(s.id) + '</div><div class="meta">' + esc(s.tool) + ' · ' + (s.prompt_count ?? 0) + ' prompts</div><div class="meta">' + esc(s.project_path ?? '') + '</div>';
    d.onclick = () => selectSession(s.id);
    box.appendChild(d);
  }
}

function esc(s) { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML; }

async function selectSession(id) {
  currentSession = id;
  await loadSessions();
  const tl = await api('/api/sessions/' + encodeURIComponent(id) + '/timeline');
  const box = $('#timeline');
  if (!tl || !tl.session) { box.innerHTML = '<div class="empty">Session not found</div>'; return; }
  const s = tl.session;
  let html = '<div class="event"><div class="head"><span class="badge kind">SESSION</span><span>' + esc(s.tool) + ' · ' + esc(s.model ?? '—') + '</span></div><div class="detail">' + esc(s.project_path ?? '') + '</div></div>';
  for (const e of tl.events) {
    const badge = e.status ? '<span class="badge ' + e.status + '">' + e.status.toUpperCase() + '</span>' : '<span class="badge kind">' + e.kind.toUpperCase() + '</span>';
    html += '<div class="event"><div class="head">' + badge + '<span>' + (e.created_at ? new Date(e.created_at*1000).toISOString() : '—') + '</span></div><div class="text">' + esc(e.text) + '</div>';
    if (e.kind === 'diff' && e.detail && e.detail.patch) html += '<div class="detail">' + esc(String(e.detail.patch).slice(0, 800)) + '</div>';
    if (e.kind === 'test_run' && e.detail && e.detail.output) html += '<div class="detail">' + esc(String(e.detail.output).slice(0, 800)) + '</div>';
    if (e.kind === 'commit' && e.detail) html += '<div class="detail">' + esc(String(e.detail.sha ?? '').slice(0, 12)) + ' · ' + esc(String(e.detail.author ?? '')) + '</div>';
    html += '</div>';
  }
  box.innerHTML = html;
}

let searchTimer = null;
async function doSearch() {
  const q = $('#q').value.trim();
  if (!q) { await loadSessions(); if (currentSession) selectSession(currentSession); return; }
  const results = await api('/api/search?q=' + encodeURIComponent(q));
  const box = $('#sessions'); box.innerHTML = '';
  if (!results.length) { box.innerHTML = '<div class="empty">No matches</div>'; return; }
  for (const r of results) {
    const d = document.createElement('div');
    d.className = 'search-hit';
    d.innerHTML = '<div class="src">' + esc(r.source) + ' · ' + esc(r.session_id) + '</div><div>' + esc(r.snippet.replace(/\\s+/g, ' ').slice(0, 160)) + '</div>';
    d.onclick = () => selectSession(r.session_id);
    box.appendChild(d);
  }
}

$('#q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(doSearch, 250); });
$('#repo').addEventListener('change', () => { $('#q').value = ''; loadSessions(); });
loadRepos().then(loadSessions);
</script></body></html>`;

function handle(db: Database.Database, req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;

  if (req.method === "GET" && path === "/") return sendHtml(res, PAGE);

  if (req.method === "GET" && path === "/api/repos") return sendJson(res, 200, listRepos(db));

  if (req.method === "GET" && path === "/api/sessions") {
    const repo = url.searchParams.get("repo") ?? undefined;
    return sendJson(res, 200, listSessions(db, repo));
  }

  const tlMatch = path.match(/^\/api\/sessions\/([^/]+)\/timeline$/);
  if (req.method === "GET" && tlMatch) {
    const id = decodeURIComponent(tlMatch[1]);
    const tl = getTimeline(db, id);
    if (!tl) return sendJson(res, 404, { error: "not found" });
    return sendJson(res, 200, tl);
  }

  if (req.method === "GET" && path === "/api/search") {
    const q = url.searchParams.get("q") ?? "";
    return sendJson(res, 200, search(db, q, 20));
  }

  if (req.method === "GET" && path === "/api/primer") {
    const repo = url.searchParams.get("repo");
    if (!repo) return sendJson(res, 400, { error: "repo required" });
    const days = Number(url.searchParams.get("days") ?? "7");
    return sendJson(res, 200, repoPrimer(db, repo, Number.isFinite(days) ? days : 7));
  }

  sendJson(res, 404, { error: "not found" });
}

/** Create an HTTP server exposing the SessionLedger web UI and JSON API. */
export function createServer(db: Database.Database, _opts: ServerOptions = {}): Server {
  return httpCreateServer((req, res) => {
    try { handle(db, req, res); }
    catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Start the server; resolves with the bound port. */
export function serve(db: Database.Database, opts: ServerOptions = {}): Promise<{ server: Server; port: number }> {
  const server = createServer(db, opts);
  const port = opts.port ?? 0;
  const host = opts.host ?? "127.0.0.1";
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const bound = typeof addr === "object" && addr ? addr.port : port;
      resolve({ server, port: bound });
    });
  });
}
