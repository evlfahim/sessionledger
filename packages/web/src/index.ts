import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import Database from "better-sqlite3";
import type { Database as SqliteDb } from "better-sqlite3";
import { CORE_VERSION, migrate, serve } from "@session-ledger/core";

export function appInfo() {
  return { name: "@session-ledger/web", coreVersion: CORE_VERSION };
}

export function defaultDbPath(): string {
  const env = process.env.SESSION_LEDGER_DB;
  if (env) return env;
  const dir = join(homedir(), ".session-ledger");
  mkdirSync(dir, { recursive: true });
  return join(dir, "ledger.db");
}

export function openDb(dbPath = defaultDbPath()): SqliteDb {
  const db = new Database(dbPath);
  migrate(db);
  return db;
}

export async function start(opts: { port?: number; host?: string; dbPath?: string } = {}): Promise<{ server: import("node:http").Server; port: number; db: SqliteDb; url: string }> {
  const db = openDb(opts.dbPath);
  const { server, port } = await serve(db, { port: opts.port ?? 0, host: opts.host ?? "127.0.0.1" });
  return { server, port, db, url: `http://127.0.0.1:${port}/` };
}
