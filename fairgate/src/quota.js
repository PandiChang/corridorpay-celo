import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";

/**
 * FairGate's core policy state: free quota is keyed by the OPERATOR
 * ACCOUNT — NOT by wallet address or agent key. One operator can run many
 * agent keys (all bound to the same account through the Agent Vault
 * console sign-in); they all draw from the same daily free pool. That is
 * the whole point of binding agents to an account instead of handing out
 * per-key quotas: minting a fresh key mints no new free calls.
 *
 * Persisted to data/quota.json so a restart does not reset anyone's quota.
 */
const dataDir = join(config.root, "data");
const storePath = join(dataDir, "quota.json");

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function load() {
  if (!existsSync(storePath)) return {};
  try { return JSON.parse(readFileSync(storePath, "utf8")); } catch { return {}; }
}

function save(db) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(storePath, JSON.stringify(db, null, 2));
}

function recordFor(db, accountKey) {
  const day = todayUtc();
  const key = String(accountKey);
  if (!db[key] || db[key].day !== day) db[key] = { day, freeUsed: 0, paidCount: 0, agents: {} };
  return db[key];
}

/** How many free calls this operator account has left today. */
export function freeRemaining(accountKey) {
  const db = load();
  const rec = recordFor(db, accountKey);
  return Math.max(0, config.freeQuotaPerAccountPerDay - rec.freeUsed);
}

/** Consume one free call for this account (called only after a free serve). */
export function consumeFree(accountKey, agentAddress) {
  const db = load();
  const rec = recordFor(db, accountKey);
  rec.freeUsed += 1;
  if (agentAddress) rec.agents[agentAddress.toLowerCase()] = true;
  save(db);
  return Math.max(0, config.freeQuotaPerAccountPerDay - rec.freeUsed);
}

/** Record a paid call for this account. */
export function recordPaid(accountKey, agentAddress) {
  const db = load();
  const rec = recordFor(db, accountKey);
  rec.paidCount += 1;
  if (agentAddress) rec.agents[agentAddress.toLowerCase()] = true;
  save(db);
  return rec.paidCount;
}
