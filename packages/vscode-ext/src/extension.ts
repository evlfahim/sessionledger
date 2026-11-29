import * as vscode from "vscode";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrate, CORE_VERSION } from "@session-ledger/core";
import { listSessions, listRepos, timelineFor, renderSessionListHtml, renderTimelineHtml } from "./viewmodel.js";

const VIEW_ID = "sessionLedger.sessions";

function defaultDbPath(): string {
  const env = process.env.SESSION_LEDGER_DB;
  if (env) return env;
  const home = process.env.HOME ?? process.env.USERPROFILE ?? ".";
  return `${home}/.session-ledger/ledger.db`;
}

function openDb(): Database.Database {
  const path = defaultDbPath();
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  migrate(db);
  return db;
}

class SessionLedgerProvider implements vscode.TreeDataProvider<SessionItem> {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  constructor(private db: Database.Database) {}
  refresh() { this._onDidChange.fire(); }
  getTreeItem(item: SessionItem): vscode.TreeItem { return item; }
  getChildren(): SessionItem[] {
    return listSessions(this.db).map((s) => new SessionItem(s.id, s.tool, s.prompt_count, s.project_path));
  }
}

class SessionItem extends vscode.TreeItem {
  constructor(public readonly sessionId: string, tool: string, promptCount: number, repo: string | null) {
    super(sessionId, vscode.TreeItemCollapsibleState.None);
    this.description = `${tool} · ${promptCount} prompts`;
    this.tooltip = repo ?? sessionId;
    this.contextValue = "session";
    this.iconPath = new vscode.ThemeIcon("history");
    this.command = { command: "sessionLedger.openTimeline", title: "Open Session", arguments: [this] };
  }
}

class TimelinePanel {
  static current: TimelinePanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private readonly db: Database.Database;
  private activeId: string | null = null;
  constructor(db: Database.Database, sessionId: string | null) {
    this.db = db;
    this.activeId = sessionId;
    this.panel = vscode.window.createWebviewPanel("sessionLedger.timeline", "SessionLedger", vscode.ViewColumn.One, {
      enableScripts: true,
      retainContextWhenHidden: true,
    });
    this.panel.onDidDispose(() => { TimelinePanel.current = undefined; });
    this.panel.webview.onDidReceiveMessage((msg) => {
      if (msg?.type === "select" && typeof msg.id === "string") { this.activeId = msg.id; this.render(); }
    });
    this.render();
  }
  show(sessionId: string) { this.activeId = sessionId; this.render(); this.panel.reveal(); }
  refresh() { this.render(); }
  private render() {
    const sessions = listSessions(this.db);
    const tl = this.activeId ? timelineFor(this.db, this.activeId) : null;
    this.panel.webview.html = this.html(sessions, tl);
  }
  private html(sessions: ReturnType<typeof listSessions>, tl: ReturnType<typeof timelineFor>): string {
    const list = renderSessionListHtml(sessions, this.activeId);
    const timeline = tl ? renderTimelineHtml(tl) : `<div class="empty">Select a session</div>`;
    return `<!doctype html><html><head><meta charset="utf-8"><style>
      :root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;font-family:ui-monospace,Menlo,monospace;background:#0f1115;color:#e6e6e6;display:grid;grid-template-columns:280px 1fr;height:100vh}
      #list{border-right:1px solid #262a33;overflow-y:auto;padding:8px}
      .session{padding:10px;border-radius:6px;cursor:pointer;margin-bottom:4px}
      .session:hover{background:#171a21}.session.active{background:#1c2230;border-left:3px solid #6ea8fe}
      .id{font-size:12px;word-break:break-all}.meta{font-size:10px;color:#6b7482;margin-top:4px}
      #timeline{padding:14px;overflow-y:auto}
      .session-head{margin-bottom:12px}.session-id{font-size:13px;word-break:break-all}.session-meta{font-size:11px;color:#6b7482;margin-top:4px}
      .event{padding:10px;border:1px solid #232833;border-radius:8px;margin-bottom:10px;background:#14171d}
      .head{display:flex;gap:8px;align-items:center;font-size:10px;color:#8b95a5;margin-bottom:6px}
      .icon{color:#6ea8fe;font-weight:700}.time{margin-left:auto}
      .badge{padding:2px 8px;border-radius:999px;font-size:9px;font-weight:700;letter-spacing:.5px}
      .badge.pass{background:#12351f;color:#4ade80;border:1px solid #1f5c33}
      .badge.fail{background:#3a1518;color:#f87171;border:1px solid #6b2226}
      .badge.pending{background:#332a12;color:#fbbf24;border:1px solid #5c4a1a}
      .badge.kind{background:#1b2230;color:#6ea8fe;border:1px solid #2a3a55}
      .badge.neutral{background:#1b2230;color:#8b95a5;border:1px solid #2a3a55}
      .text{font-size:12px;white-space:pre-wrap;word-break:break-word}
      pre{margin:6px 0 0;padding:8px;background:#0c0e12;border-radius:6px;font-size:10px;overflow-x:auto;white-space:pre-wrap;word-break:break-word}
      .detail{margin-top:6px;font-size:10px;color:#7d8797}
      .empty{color:#6b7482;padding:24px;text-align:center}
    </style></head><body>
      <div id="list">${list}</div>
      <div id="timeline">${timeline}</div>
      <script>
        const vscode = acquireVsCodeApi();
        document.querySelectorAll('.session').forEach(el => el.addEventListener('click', () => { vscode.postMessage({type:'select', id: el.dataset.id}); }));
      </script>
    </body></html>`;
  }
}

export function activate(context: vscode.ExtensionContext) {
  const db = openDb();
  const provider = new SessionLedgerProvider(db);
  const tree = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: provider });
  const openCmd = vscode.commands.registerCommand("sessionLedger.openTimeline", (item?: SessionItem) => {
    const id = item?.sessionId ?? (listSessions(db)[0]?.id ?? null);
    if (TimelinePanel.current) { TimelinePanel.current.show(id ?? ""); return; }
    new TimelinePanel(db, id);
  });
  const refreshCmd = vscode.commands.registerCommand("sessionLedger.refresh", () => { provider.refresh(); TimelinePanel.current?.refresh(); });
  context.subscriptions.push(tree, openCmd, refreshCmd, { dispose: () => db.close() });
  vscode.window.showInformationMessage(`SessionLedger activated (core ${CORE_VERSION})`);
}

export function deactivate() {}
