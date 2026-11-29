import { describe, it, expect } from "vitest";
import { activate } from "../src/extension.js";

describe("vscode-ext scaffold", () => {
  it("activates without throwing", () => {
    expect(() => activate()).not.toThrow();
  });
});
