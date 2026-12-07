// Append-only audit ledger. Every step of a remittance — order intake,
// policy verdict, quote, payload prepared, broadcast hash, receipt — is one
// JSON line in ledger/ledger.jsonl, so the whole run can be audited and the
// on-chain evidence links in the README can be traced back to a record.

import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LEDGER_PATH =
  process.env.LEDGER_PATH ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'ledger', 'ledger.jsonl');

export function record(entry) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
  appendFileSync(LEDGER_PATH, line);
  return entry;
}

export function readAll() {
  if (!existsSync(LEDGER_PATH)) return [];
  return readFileSync(LEDGER_PATH, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

// Sum of USD₮ sold by settled (or broadcast) swaps today, for the daily cap.
export function spentTodayUsdt(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return readAll()
    .filter((e) => e.type === 'swap_broadcast' && e.ts?.slice(0, 10) === day)
    .reduce((sum, e) => sum + (e.amountUsdt ?? 0), 0);
}
