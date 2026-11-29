import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { CORE_VERSION, migrate, search } from "../src/index.js";

describe("core scaffold", () => {
  it("exposes a version", () => {
    expect(CORE_VERSION).toBe("0.1.0");
  });

  it("search() returns an array", () => {
    const db = new Database(":memory:");
    migrate(db);
    expect(search(db, "test")).toEqual([]);
    db.close();
  });
});
