import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: {
    alias: { vscode: join(here, "test", "vscode-stub.ts") },
  },
  test: { environment: "node" },
});
