# SessionLedger

Local-first, searchable timeline that links every AI coding session's prompts, diffs, test results, and commits into one queryable record — not just a transcript dump.

Built for Claude Code / Codex / OpenCode transcripts. Everything lives in a local SQLite database; no network, no accounts.

## Why it's better than chat transcripts

- **Change attribution** — each prompt is linked to the diffs it produced, the test runs it triggered, and the commits that landed in the same window.
- **Verifiable trail** — pass/fail badges on test runs, commit SHAs, and a per-repo primer ("what did I do in this repo last week?").
- **Searchable** — full-text search across prompts, diffs, test output, and commit messages with relevance ranking.
- **Resumable** — generates the right resume command per tool (`claude --resume`, `codex resume`, …).

## Install

Requires Node.js >= 20 and pnpm 9.

```bash
pnpm install
pnpm build
```

The CLI is available as `session-ledger` (via `packages/cli`); the web UI as `session-ledger-web` (via `packages/web`).

## Quick start

```bash
# Ingest a Claude Code transcript (JSONL) into the local store.
# Ingestion is a core API call (see packages/core/src/ingest.ts):
#   ingestTranscript(db, transcriptPath)
#   extractDiffs(db, sessionId, transcriptPath)
#   extractTestRuns(db, sessionId, transcriptPath)
#   linkCommits(db, sessionId)
#   linkGitDiffs(db, sessionId)
# The CLI then reads the same store.
node packages/cli/dist/cli.js --help

# Search across everything
node packages/cli/dist/cli.js search "auth refactor"

# Show one session's timeline
node packages/cli/dist/cli.js show <session-id>

# Repo primer: what did I do in this repo last week?
node packages/cli/dist/cli.js primer /path/to/repo --days 7

# Usage/cost summary
node packages/cli/dist/cli.js usage

# Resume command for a session
node packages/cli/dist/cli.js resume <session-id>
```

The database defaults to `~/.session-ledger/ledger.db` (override with `SESSION_LEDGER_DB`).

## Web UI

```bash
pnpm --filter @session-ledger/web start
# or: node packages/web/dist/cli.js --port=4173
```

Open http://127.0.0.1:4173/ — repo filter, live search, session list, and per-session timeline with status badges (pass/fail/pending), diff patches, test output, and commit details.

## VS Code extension

`packages/vscode-ext` wraps the same core package as a thin webview/sidebar:

- **SessionLedger** sidebar (Explorer view) listing sessions
- **SessionLedger: Open Timeline** command — dark-themed webview timeline with click-to-select
- **SessionLedger: Refresh** command

To turn it into a plugin:

1. `cd packages/vscode-ext && pnpm build`
2. Package with `vsce package` (or `npx @vscode/vsce package`) — this produces a `.vsix`
3. Install locally: `code --install-extension session-ledger-<version>.vsix`
4. Or publish to the VS Code Marketplace with `vsce publish`

The extension depends on `@session-ledger/core` (workspace) and `better-sqlite3`; the core logic (ingest, index, timeline query, search) is UI-agnostic and shared with the CLI and web UI.

## Architecture

```
                 ┌──────────────────────────────┐
                 │      @session-ledger/core    │
                 │  ingest · index · search     │
                 │  timeline · primer · usage   │
                 │  resume · server (HTTP)      │
                 └──────────────┬───────────────┘
                                │
        ┌───────────────────────┼────────────────────────┐
        │                       │                        │
 ┌──────▼──────┐      ┌─────────▼────────┐      ┌─────────▼────────┐
 │  CLI        │      │  Web UI          │      │  VS Code ext     │
 │  (bin)      │      │  (local server + │      │  (sidebar +      │
 │             │      │   SPA)           │      │   webview)       │
 └─────────────┘      └──────────────────┘      └──────────────────┘
        │                       │                        │
        └───────────┬───────────┴────────────────────────┘
                    ▼
          SQLite (better-sqlite3)
          sessions · prompts · diffs ·
          test_runs · commits · FTS5 index
```

- **packages/core** — UI-agnostic TypeScript package: schema/migrations, transcript ingest, git linkage, diff extraction, test-run capture, FTS5 search, timeline query, repo primer, usage/cost summary, resume-command generation, and the local HTTP server.
- **packages/cli** — `session-ledger` binary: `search`, `show`, `primer`, `usage`, `resume`.
- **packages/web** — local web app (`session-ledger-web`): repo filter, live search, timeline view.
- **packages/vscode-ext** — VS Code extension: sidebar + webview timeline.

## Development

```bash
pnpm build      # build all packages
pnpm test       # run all tests (vitest)
pnpm typecheck  # typecheck all packages
```

Tests use temp databases and fixtures under `packages/core/test/fixtures/`; no network or real user data required.

## Data model

- `sessions` — one row per AI coding session (tool, model, project path, start/end)
- `prompts` — per-prompt events (user prompt, assistant reply, timestamp)
- `diffs` — file diffs extracted from transcript tool calls / git
- `test_runs` — test command runs with exit codes and pass/fail status
- `commits` — git commits in the session time window
- FTS5 virtual table over prompts, diffs, test output, and commit messages
