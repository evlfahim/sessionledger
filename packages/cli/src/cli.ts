#!/usr/bin/env node
import { CORE_VERSION } from "@session-ledger/core";

const args = process.argv.slice(2);
const cmd = args[0];

if (cmd === "--version" || cmd === "-v") {
  console.log(CORE_VERSION);
} else if (cmd === "search") {
  console.log("search: not implemented yet");
} else if (cmd === "show") {
  console.log("show: not implemented yet");
} else if (cmd === "primer") {
  console.log("primer: not implemented yet");
} else {
  console.log(`session-ledger ${CORE_VERSION} — commands: search, show, primer`);
}
