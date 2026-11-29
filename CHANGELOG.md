# Changelog

## 0.1.0

First public release.

### Core
- Local-first SQLite store (better-sqlite3) with schema/migrations for sessions, prompts, diffs, test_runs, commits, and an FTS5 index
- Transcript ingest for Claude Code JSONL transcripts (`~/.claude/projects`)
- Per-prompt extraction: user prompt, assistant reply, file diffs, test command runs, git commits
- Git linkage: commits in the session time window attached to prompts
- Diff extraction from transcript tool calls and git diffs
- Test-run capture: parse test command output/exit codes, attach pass/fail to the timeline
- Full-text search across prompts, diffs, test output, and commit messages with relevance ranking and snippets
- Timeline query API: session → ordered events with status badges (pass/fail/pending)
- Repo primer: "what did I do in this repo last week?" with linked commits
- Usage/cost summary per tool, model, and project
- Resume-command generation per tool (`claude --resume`, `codex resume`, …)
- Incremental FTS index maintenance on ingest

### CLI (`session-ledger`)
- `ingest <transcript> [--db <path>]` — index a transcript without hand-rolling a script
- `search <query>` — full-text search with normalized scores and snippets
- `show <session-id>` — ordered timeline for one session
- `primer <repo> [--days N]` — repo-scoped context summary with linked commits
- `usage` — per tool/model/project summary
- `resume <session-id>` — resume command for a session

### Web UI (`session-ledger-web`)
- Local web app: repo filter, live search, timeline view

### VS Code extension
- Sidebar tree view + webview timeline wrapping the core package
