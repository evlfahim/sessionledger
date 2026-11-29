export const CORE_VERSION = "0.1.0";

export function search(_query: string): unknown[] {
  throw new Error("search() not implemented yet");
}
export * from "./schema.js";
export * from "./ingest.js";
export * from "./git.js";
export * from "./diffs.js";
export * from "./testruns.js";
