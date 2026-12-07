import { privateKeyToAccount } from "viem/accounts";
import { config, requireKey } from "./config.js";
import { signRequest } from "./auth.js";
import { buildPaymentPayload } from "./x402.js";
import { VaultClient } from "./vault.js";

/**
 * FairGate demo buyer — the full Track 2 flow, end to end:
 *
 *  1. SIGN IN through Agent Vault: this agent opens the operator console
 *     in the vault's proxied browser and fills the login form with mock
 *     tokens. The real password is typed by the vault proxy; this process
 *     never sees it. The dashboard shows a pairing code.
 *     (If AGENTVAULT_ACCESS_TOKEN is unset, set PAIRING_CODE instead: the
 *     operator reads the code off their console dashboard and hands it to
 *     the agent — the same code, fetched by hand.)
 *  2. PAIR: the agent presents the code with a signed request; the API
 *     binds this key to the operator account.
 *  3. CALL: signed requests draw the ACCOUNT's free quota (shared by all
 *     of the operator's keys); once drained, the API answers 402 and the
 *     agent pays $0.01 USDT via x402 and retries.
 *
 * Usage: node src/agent-client.js [calls] [baseUrl]
 */
const calls = Number(process.argv[2] || 5);
const base = process.argv[3] || `http://localhost:${config.port}`;

const agentKey = requireKey("agentPrivateKey");
const account = privateKeyToAccount(agentKey);
console.log("Agent:", account.address);

async function signedFetch(method, path, body) {
  const headers = await signRequest(account, method, path);
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res;
}

// 0. Already bound?
let who = await (await signedFetch("GET", "/api/v1/whoami")).json();
console.log("whoami:", JSON.stringify(who));

if (!who.bound) {
  // 1. Get the pairing code — through the vault, or from the operator.
  let code = process.env.PAIRING_CODE || null;
  if (!code && config.vaultAccessToken) {
    console.log("Signing in to the console through Agent Vault (mock tokens only)…");
    const vault = new VaultClient();
    code = await vault.signInAndGetPairingCode(config.consoleUrl);
    console.log("Pairing code read from the console dashboard:", code);
  }
  if (!code) {
    console.error(
      "Not bound, and no way to get a pairing code: set AGENTVAULT_ACCESS_TOKEN (vault sign-in) " +
      "or PAIRING_CODE (operator reads it off the console dashboard).",
    );
    process.exit(1);
  }
  // 2. Pair this key to the operator account.
  const pairRes = await signedFetch("POST", "/api/v1/pair", { code });
  const pairBody = await pairRes.json().catch(() => ({}));
  console.log(`pair -> HTTP ${pairRes.status}`, JSON.stringify(pairBody));
  if (!pairRes.ok) process.exit(1);
  who = await (await signedFetch("GET", "/api/v1/whoami")).json();
  console.log("whoami:", JSON.stringify(who));
}

// 3. Call the gated API.
const path = "/api/v1/brief";
for (let i = 1; i <= calls; i++) {
  const res = await signedFetch("GET", path);
  if (res.status === 402) {
    const challenge = await res.json();
    const payTo = challenge.accepts?.[0]?.payTo;
    console.log(`call ${i}: 402 Payment Required (payTo ${payTo}) — paying $0.01 USDT via x402…`);
    const payment = await buildPaymentPayload(account, payTo);
    const headers = await signRequest(account, "GET", path);
    const paid = await fetch(`${base}${path}`, { headers: { ...headers, "PAYMENT-SIGNATURE": payment } });
    const body = await paid.json().catch(() => ({}));
    console.log(`call ${i}: retry -> HTTP ${paid.status}`, JSON.stringify(body.billing || body));
    if (paid.headers.get("payment-response")) {
      console.log(`call ${i}: PAYMENT-RESPONSE ${Buffer.from(paid.headers.get("payment-response"), "base64").toString()}`);
    }
  } else {
    const body = await res.json().catch(() => ({}));
    console.log(`call ${i}: HTTP ${res.status}`, JSON.stringify(body.billing || body));
  }
}
