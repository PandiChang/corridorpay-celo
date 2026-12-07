import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { recoverMessageAddress, getAddress } from "viem";
import { config } from "./config.js";

/**
 * FairGate request authentication: the agent signs a canonical message
 * with the same key that owns its ERC-8004 identity.
 *
 *   message = "FairGate request v1\n<unix timestamp>\n<METHOD>\n<path>\n<nonce>"
 *   headers = x-agent-address / x-agent-timestamp / x-agent-nonce / x-agent-signature
 *
 * The nonce (16 random hex chars, generated per request) makes every
 * signed request unique — without it, two identical calls inside the
 * same second would produce the same signature and the second would be
 * rejected as a replay.
 *
 * The signature is an EIP-191 personal_sign over that message. The server
 * recovers the signer, compares it to the claimed address, enforces a
 * ±300 s freshness window, and rejects replays: every accepted signature
 * hash is remembered (persisted) until its window closes, so the same
 * signed request can never be served twice.
 */

export const AUTH_WINDOW_SECONDS = 300;

export function authMessage(timestamp, method, path, nonce) {
  return `FairGate request v1\n${timestamp}\n${method.toUpperCase()}\n${path}\n${nonce}`;
}

/** Client side: produce the four auth headers for one request. */
export async function signRequest(account, method, path, timestamp = Math.floor(Date.now() / 1000)) {
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = [...nonceBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const signature = await account.signMessage({ message: authMessage(timestamp, method, path, nonce) });
  return {
    "x-agent-address": account.address,
    "x-agent-timestamp": String(timestamp),
    "x-agent-nonce": nonce,
    "x-agent-signature": signature,
  };
}

const replayPath = join(config.root, "data", "replay.json");

function loadReplay() {
  if (!existsSync(replayPath)) return {};
  try { return JSON.parse(readFileSync(replayPath, "utf8")); } catch { return {}; }
}

function saveReplay(db) {
  mkdirSync(join(config.root, "data"), { recursive: true });
  writeFileSync(replayPath, JSON.stringify(db, null, 2));
}

function pruneReplay(db, now) {
  for (const [k, expiry] of Object.entries(db)) if (expiry <= now) delete db[k];
  return db;
}

/**
 * Verify auth headers for one request.
 * @returns {Promise<{ok:true, address:string} | {ok:false, error:string}>}
 */
export async function verifyAgentHeaders({ address, timestamp, nonce, signature, method, path }) {
  if (!address || !timestamp || !nonce || !signature) return { ok: false, error: "missing auth headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, error: "bad timestamp" };
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > AUTH_WINDOW_SECONDS) return { ok: false, error: "timestamp outside the freshness window" };

  let claimed;
  try { claimed = getAddress(address); } catch { return { ok: false, error: "bad address" }; }

  let recovered;
  try {
    recovered = await recoverMessageAddress({ message: authMessage(ts, method, path, nonce), signature });
  } catch (e) {
    return { ok: false, error: `signature recovery failed: ${e.shortMessage || e.message}` };
  }
  if (recovered !== claimed) return { ok: false, error: "signer does not match the claimed address" };

  const sigHash = createHash("sha256").update(signature.toLowerCase()).digest("hex");
  const db = pruneReplay(loadReplay(), now);
  if (db[sigHash]) return { ok: false, error: "replay: this signed request was already used" };
  db[sigHash] = ts + AUTH_WINDOW_SECONDS;
  saveReplay(db);

  return { ok: true, address: claimed };
}
