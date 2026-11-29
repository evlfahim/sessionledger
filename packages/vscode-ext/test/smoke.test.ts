import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("vscode-ext scaffold", () => {
  let dir: string;
  let prev: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sl-ext-"));
    prev = process.env.SESSION_LEDGER_DB;
    process.env.SESSION_LEDGER_DB = join(dir, "ledger.db");
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.SESSION_LEDGER_DB; else process.env.SESSION_LEDGER_DB = prev;
    rmSync(dir, { recursive: true, force: true });
  });
  it("activates without throwing", async () => {
    const { activate } = await import("../src/extension.js");
    expect(() => activate({ subscriptions: [] } as never)).not.toThrow();
  });
});
