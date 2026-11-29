import { describe, it, expect } from "vitest";
import { appInfo } from "../src/index.js";

describe("web scaffold", () => {
  it("reports core version", () => {
    expect(appInfo().coreVersion).toBe("0.1.0");
  });
});
