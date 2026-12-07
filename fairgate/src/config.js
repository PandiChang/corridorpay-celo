import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Minimal .env loader (no dependency): KEY=VALUE lines.
const envPath = join(root, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}

function keyFrom(fileEnv, filePath) {
  if (process.env[fileEnv]) return process.env[fileEnv].trim();
  if (filePath && existsSync(filePath)) return readFileSync(filePath, "utf8").trim();
  return null;
}

export const config = {
  root,
  port: Number(process.env.PORT || 8402),

  // Celo mainnet
  chainId: 42220,
  network: "eip155:42220",
  rpcUrl: process.env.CELO_RPC_URL || "https://forno.celo.org",

  // Tokens (Celo mainnet). USDT: EIP-712 domain name "Tether USD", version "1", 6 decimals, EIP-3009.
  usdt: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  usdtDomainName: "Tether USD",
  usdtDomainVersion: "1",

  // Registries (Celo mainnet)
  erc8004Identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",

  // ERC-8021 attribution codes for this app. `attributionCode` is our
  // self-derived app code (codeFromRepo("pandichang/fairgate")). The code
  // Loops House ASSIGNS at project registration is the one the leaderboard
  // credits — set LOOPS_ATTRIBUTION_CODE once registration returns it, and
  // every transaction will carry both codes in one suffix.
  attributionCode: "celo_9c664e72cc2b",
  repoSlug: "pandichang/fairgate",

  // Gate policy: the free quota belongs to the OPERATOR ACCOUNT (bound via
  // the Agent Vault console sign-in), never to an individual agent key.
  freeQuotaPerAccountPerDay: Number(process.env.FREE_QUOTA || 3),
  priceUsdtBaseUnits: process.env.PRICE_USDT || "10000", // $0.01

  // Operator console (the "regular website" the buyer agent signs in to
  // through Agent Vault). Must be a PUBLIC https URL for the vault proxy
  // browser to reach it — loopback/private addresses are refused by design.
  consoleUrl: process.env.CONSOLE_URL || `http://localhost:${process.env.PORT || 8402}/console`,

  // Pairing: the console shows a code derived from this secret + account +
  // agent address; the API verifies the same derivation server-side. The
  // live secret lives in .keys/portal.config.json (gitignored); the demo
  // config committed to the repo uses published throwaway values.
  pairingSecret: keyFrom("PORTAL_PAIRING_SECRET", join(root, ".keys", "portal.secret")),

  // Agent Vault hosted MCP (streamable HTTP). Auth is an OAuth access token
  // from the one-time browser sign-in (or a dashboard API key used as the
  // bearer, per the vault's API-keys page). We run NO Agent Vault code
  // locally: this client speaks JSON-RPC to the hosted server directly.
  vaultMcpUrl: process.env.AGENTVAULT_MCP_URL || "https://mcp.agentvault.io/mcp",
  vaultAccessToken: process.env.AGENTVAULT_ACCESS_TOKEN || process.env.AGENTVAULT_API_KEY || null,

  // Keys (never commit; .keys/ is gitignored)
  servicePrivateKey: keyFrom("SERVICE_PRIVATE_KEY", join(root, ".keys", "service.key")),
  agentPrivateKey: keyFrom("AGENT_PRIVATE_KEY", join(root, ".keys", "agent.key")),
  agent2PrivateKey: keyFrom("AGENT2_PRIVATE_KEY", join(root, ".keys", "agent2.key")),

  // Optional: hosted Celo facilitator key. When unset, the service self-settles
  // EIP-3009 authorizations (same on-chain mechanism, service pays gas).
  x402ApiKey: process.env.X402_API_KEY || null,
};

export function requireKey(name) {
  const v = config[name];
  if (!v) throw new Error(`Missing ${name}: set it in .env or .keys/ (see .env.example)`);
  return v;
}

/** All attribution codes a transaction must carry (assigned first). */
export function attributionCodes() {
  const assigned = process.env.LOOPS_ATTRIBUTION_CODE;
  return assigned ? [assigned, config.attributionCode] : [config.attributionCode];
}
