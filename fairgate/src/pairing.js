import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";

/**
 * Console pairing: how an agent key becomes an operator account's agent.
 *
 * 1. The operator stores the FairGate console login in their Agent Vault.
 * 2. Their agent signs in to the console THROUGH the vault proxy — it only
 *    ever handles mock tokens, never the password — and lands on the
 *    console dashboard, which displays a pairing code.
 * 3. The code is derived, not random: sha256(pairingSecret | accountId |
 *    agentAddress). The console computes it after sign-in; this module
 *    recomputes it server-side. Only someone who reached the dashboard
 *    (i.e. signed in with the vault-held credential) can know the code
 *    for a given agent address.
 * 4. The agent presents the code together with a signed request; the API
 *    binds the agent's address to the operator account. From then on the
 *    account's free quota is shared by every agent bound to it.
 *
 * Bindings persist to data/bindings.json.
 */

const storePath = join(config.root, "data", "bindings.json");

/** Demo operator accounts. The live deployment's account is chenwei. */
export const ACCOUNTS = [
  { id: "chenwei", name: "Chen Wei — MiniPay companion tooling" },
];

export function pairingCodeFor(accountId, agentAddress) {
  if (!config.pairingSecret) {
    throw new Error("PORTAL_PAIRING_SECRET is not set (see .env.example / scripts/build-portal.js)");
  }
  const hex = createHash("sha256")
    .update(`${config.pairingSecret}|${accountId}|${agentAddress.toLowerCase()}`)
    .digest("hex");
  return `FG-${hex.slice(0, 10).toUpperCase()}`;
}

function load() {
  if (!existsSync(storePath)) return { agents: {} };
  try { return JSON.parse(readFileSync(storePath, "utf8")); } catch { return { agents: {} }; }
}

function save(db) {
  mkdirSync(join(config.root, "data"), { recursive: true });
  writeFileSync(storePath, JSON.stringify(db, null, 2));
}

/**
 * Bind an agent address to the account whose pairing code matches.
 * @returns the account object, or null when the code matches no account.
 */
export function bindAgent(code, agentAddress) {
  const normalized = String(code || "").trim().toUpperCase();
  for (const account of ACCOUNTS) {
    if (pairingCodeFor(account.id, agentAddress) === normalized) {
      const db = load();
      db.agents[agentAddress.toLowerCase()] = { accountId: account.id, boundAt: new Date().toISOString() };
      save(db);
      return account;
    }
  }
  return null;
}

/** The account an agent address is bound to, or null. */
export function accountForAgent(agentAddress) {
  const db = load();
  const rec = db.agents[String(agentAddress).toLowerCase()];
  if (!rec) return null;
  return ACCOUNTS.find((a) => a.id === rec.accountId) || null;
}

/** All agent addresses bound to an account. */
export function agentsForAccount(accountId) {
  const db = load();
  return Object.entries(db.agents)
    .filter(([, v]) => v.accountId === accountId)
    .map(([addr]) => addr);
}
