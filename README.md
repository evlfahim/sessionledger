# SessionLedger

**A local-first, searchable timeline that links every AI coding session's prompts, diffs, test results, and commits into one queryable record — not just a transcript dump.**

![SessionLedger web UI (desktop)](docs/screenshots/desktop.png)

![SessionLedger web UI (mobile)](docs/screenshots/mobile.png)

Built for Claude Code / Codex / OpenCode transcripts. Everything lives in a local SQLite database — no network, no accounts, no telemetry.

## Why it's better than the alternatives

| Tool | What it does | What's missing |
| --- | --- | --- |
| **SessionLedger** | Per-prompt timeline: prompt → diff → test result → commit, with pass/fail badges and FTS5 search | — |
| claude-mem | Context injection from past sessions | No verifiable change/test/commit trail |
| nicknisi/sessions | Search/resume of sessions | No diff/test/commit linkage |
| jazzyalex/agent-sessions | Transcript browsing | No structured change history |
| paperboytm/spool | Session storage | No per-prompt change attribution |

## Features

- **Ingest** Claude Code / Codex / OpenCode session transcripts (JSONL) from local disk into a local SQLite store
- **Per-prompt events**: user prompt, assistant reply, file diffs, test command runs, and git commits
- **Unified timeline** per session: prompt → diff → test result → commit, with status badges (pass/fail/pending)
- **Full-text search** across prompts, diffs, test output, and commit messages with relevance ranking and snippets
- **Repo primer**: "what did I do in this repo last week?" with linked commits
- **Resume commands** generated per tool (`claude --resume`, `codex resume`, …)
- **Usage/cost summary** per tool, model, and project
- **VS Code extension** (sidebar + webview timeline) and a **local web UI**, both wrapping the same UI-agnostic core

## Install

Requires Node.js >= 20 and pnpm 9.

```bash
pnpm install
pnpm build
```

The CLI is available as `session-ledger` (via `packages/cli`); the web UI as `session-ledger-web` (via `packages/web`).

## Quick start

```bash
# Ingest a Claude Code transcript (JSONL) into the local store
node packages/cli/dist/cli.js ingest path/to/transcript.jsonl
# Use --db <path> to target a specific store (default: ~/.session-ledger/ledger.db)
node packages/cli/dist/cli.js ingest path/to/transcript.jsonl --db ./ledger.db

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

The database defaults to `~/.session-ledger/ledger.db` (override with `SESSION_LEDGER_DB` or `--db`).

## Web UI

```bash
node packages/web/dist/cli.js
```

Serves a local web app (repo filter, live search, timeline view).

## VS Code extension

`packages/vscode-ext` is a thin wrapper around the core package: a sidebar tree view and a webview timeline. To try it, open the repo in VS Code and press F5 (or install the built extension). The core logic (ingest, index, search, timeline, primer, usage, resume) is UI-agnostic, so the same package backs the CLI, the web UI, and the extension.

## Architecture

```
┌──────────────┐   ┌──────────────┐   ┌──────────────────┐
│  CLI (bin)   │   │  Web UI (bin)│   │  VS Code ext     │
└──────┬───────┘   └──────┬───────┘   └────────┬─────────┘
       └──────────────────┼─────────────────────┘
                          ▼
              @session-ledger/core
              (ingest · index · search · timeline)
                          ▼
              SQLite (better-sqlite3)
              sessions · prompts · diffs ·
              test_runs · commits · FTS5 index
```

- **packages/core** — UI-agnostic TypeScript package: schema/migrations, transcript ingest, git linkage, diff extraction, test-run capture, FTS5 search, timeline query, repo primer, usage/cost summary, resume-command generation, and the local HTTP server.
- **packages/cli** — `session-ledger` binary: `ingest`, `search`, `show`, `primer`, `usage`, `resume`.
- **packages/web** — local web app (`session-ledger-web`): repo filter, live search, timeline view.
- **packages/vscode-ext** — VS Code extension: sidebar + webview timeline.

## Tests

```bash
pnpm test        # run all tests (vitest)
pnpm typecheck   # typecheck all packages
```

Tests use temp databases and fixtures under `packages/core/test/fixtures/`; no network or real user data required.

## Data model

- `sessions` — one row per AI coding session (tool, model, project path, start/end)
- `prompts` — per-prompt events (user prompt, assistant reply, timestamp)
- `diffs` — file diffs extracted from transcript tool calls / git
- `test_runs` — test command runs with exit codes and pass/fail status
- `commits` — git commits in the session time window
- FTS5 virtual table over prompts, diffs, test output, and commit messages

## Becoming a plugin

The core logic lives in `@session-ledger/core` with a CLI entry point. The VS Code extension is a thin webview/sidebar wrapper around it, and the web UI is a second thin wrapper — so the same core can be shipped as a VS Code extension, a CLI, or a local web app without changes. To turn it into a plugin: build the core, point the extension's `package.json` at the built core, and package with `vsce`.

## License

MIT
