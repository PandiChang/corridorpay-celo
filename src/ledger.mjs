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

// Sum of USD₮ committed today, for the daily cap. Counts BOTH broadcast
// swaps and payload-prepared (pending) swaps, de-duplicated by rfqId with
// the broadcast record winning — so the cap cannot be dodged by simply
// never running --verify after signing.
export function spentTodayUsdt(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const byRfq = new Map();
  for (const e of readAll()) {
    if (e.ts?.slice(0, 10) !== day) continue;
    if (e.type === 'swap_payload_prepared' && e.rfqId) {
      if (!byRfq.has(e.rfqId)) byRfq.set(e.rfqId, e.amountUsdt ?? 0);
    }
    if (e.type === 'swap_broadcast') {
      byRfq.set(e.rfqId ?? `tx:${e.txHash}`, e.amountUsdt ?? byRfq.get(e.rfqId) ?? 0);
    }
    if (e.type === 'payout_broadcast' && e.usdtEquivalent) {
      byRfq.set(`payout:${e.txHash}`, e.usdtEquivalent);
    }
  }
  return [...byRfq.values()].reduce((sum, v) => sum + v, 0);
}
