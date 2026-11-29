#!/usr/bin/env node
import { start } from "./index.js";

const portArg = process.argv.find((a) => a.startsWith("--port="));
const port = portArg ? Number(portArg.split("=")[1]) : Number(process.env.PORT ?? 4173);

start({ port }).then(({ url }) => {
  console.log(`SessionLedger web UI: ${url}`);
}).catch((err) => { console.error(err); process.exit(1); });
