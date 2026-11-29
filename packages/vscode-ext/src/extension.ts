import { CORE_VERSION } from "@session-ledger/core";

export function activate() {
  // eslint-disable-next-line no-console
  console.log(`SessionLedger extension activating (core ${CORE_VERSION})`);
}

export function deactivate() {}
