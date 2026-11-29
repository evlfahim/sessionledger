# SessionLedger

> A local-first, searchable timeline that links every AI coding session's prompts, diffs, test results, and commits into one queryable record — not just a transcript dump.

Task: SessionLedger: local-first AI coding session log that links prompts, diffs, test results and commits into one searchable timeline; better than chat transcripts by showing what changed and why #productivity #vscode #web _(idea from Jarvis)_

## Why it is better than what exists
- claude-mem (context injection without a verifiable change/test/commit trail)
- nicknisi/sessions (search/resume but no diff/test/commit linkage)
- jazzyalex/agent-sessions (transcript browsing without structured change history)
- paperboytm/spool (session storage without per-prompt change attribution)

## Features
- Ingest Claude Code / Codex / OpenCode session transcripts from local disk into a local SQLite store
- Extract per-prompt events: user prompt, assistant reply, file diffs, test command runs, and git commits
- Unified timeline view per session: prompt → diff → test result → commit, with status badges (pass/fail/pending)
- Full-text search across prompts, diffs, test output, and commit messages with relevance ranking
- Repo-scoped context primer: 'what did I do in this repo last week?' with linked commits
- Resume command generation (claude --resume / codex resume) per session
- Usage/cost summary per tool, model, and project
- VS Code extension wrapping the same core (webview timeline + sidebar), with the core logic kept UI-agnostic

## Stack
TypeScript/Node (Bun or tsx), SQLite (better-sqlite3) for storage, vanilla web UI (or React) served locally, VS Code extension via webview

## Becoming a plugin
Core logic (ingest, index, timeline query, search) lives in a UI-agnostic TypeScript package (session-ledger-core) with a CLI entry point; the VS Code extension is a thin webview/sidebar wrapper around it, and the web UI is a second thin wrapper — so the same core can be shipped as a VS Code extension, a CLI, or a local web app without changes

## Steps
- [x] 1. Scaffold pnpm/bun monorepo: packages/core (ingest+index+search), packages/cli, packages/web, packages/vscode-ext; add vitest and a failing smoke test
- [x] 2. Define the event schema (session, prompt, diff, test_run, commit) and SQLite migration; write schema test
- [x] 3. Implement transcript ingest for Claude Code JSONL (~/.claude/projects) with a fixture; test that a sample transcript yields session+prompt events
- [x] 4. Implement git linkage: scan repo for commits in session time window and attach to prompts; test with a fixture repo
- [x] 5. Implement diff extraction from transcript tool calls and git diff; test that a prompt links to its changed files
- [x] 6. Implement test-run capture (parse test command output/exit codes from transcript) and attach pass/fail to the timeline; test with fixture
- [x] 7. Build full-text search over prompts/diffs/test output/commit messages (SQLite FTS5); test ranking on fixture data
- [x] 8. Build the timeline query API (session → ordered events with status); test ordering and linkage
- [x] 9. Build the CLI: `session-ledger search`, `session-ledger show <id>`, `session-ledger primer <repo>`; test each command
- [x] 10. Build the local web UI (timeline view, search box, repo filter) served by the core package; test with a smoke check
- [x] 11. Build the VS Code extension (sidebar + webview timeline) wrapping the core package; verify it activates and renders fixture data
- [x] 12. Add usage/cost summary command (per tool/model/project); test output shape
- [x] 13. Add resume-command generation per session; test output
- [x] 14. Write README: install, run CLI/web, how to turn it into a VS Code plugin, architecture diagram
- [x] 15. Add `session-ledger ingest <transcript>` (and a `--db` flag) so users can index transcripts without hand-rolling a script
- [x] 16. Fix FTS5 ranking/snippets: normalize bm25 scores for display, rank sensibly, and avoid highlighting inside filenames/tokens
- [ ] 17. Make search/show/resume/primer exit codes and empty-result behavior consistent, and validate primer repo paths
- [ ] 18. Rebuild the FTS index incrementally (on ingest) instead of on every search query
