import { describe, it, expect } from "vitest";
import { CORE_VERSION, search } from "../src/index.js";

describe("core scaffold", () => {
  it("exposes a version", () => {
    expect(CORE_VERSION).toBe("0.1.0");
  });

  it("search() returns results (not yet implemented)", () => {
    expect(search("test")).toBeDefined();
  });
});
