import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { config } from "../src/config.js";

/**
 * Build portal/console.html from portal/console.template.html.
 *
 * Config source: .keys/portal.config.json when present (the live
 * deployment — gitignored, holds the real demo password and the pairing
 * secret), otherwise portal/portal.config.example.json (published
 * throwaway values, for judges replaying the build).
 *
 * The pairing secret is also written to .keys/portal.secret so the API
 * server (src/config.js) verifies codes against the same secret the
 * console derives them from.
 */
const keysConfig = join(config.root, ".keys", "portal.config.json");
const exampleConfig = join(config.root, "portal", "portal.config.example.json");
const cfgPath = existsSync(keysConfig) ? keysConfig : exampleConfig;
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));

for (const field of ["accountId", "accountName", "agentAddress", "username", "password", "pairingSecret"]) {
  if (!cfg[field]) throw new Error(`portal config ${cfgPath} is missing "${field}"`);
}

const passwordSha256 = createHash("sha256").update(cfg.password).digest("hex");

let html = readFileSync(join(config.root, "portal", "console.template.html"), "utf8");
html = html
  .replace("__ACCOUNT_ID__", cfg.accountId)
  .replace("__ACCOUNT_NAME__", cfg.accountName)
  .replace("__AGENT_ADDRESS__", cfg.agentAddress)
  .replace("__CONSOLE_USERNAME__", cfg.username)
  .replace("__PASSWORD_SHA256__", passwordSha256)
  .replace("__PAIRING_SECRET__", cfg.pairingSecret);

writeFileSync(join(config.root, "portal", "console.html"), html);
mkdirSync(join(config.root, ".keys"), { recursive: true });
writeFileSync(join(config.root, ".keys", "portal.secret"), cfg.pairingSecret + "\n");

console.log(`Built portal/console.html from ${cfgPath === keysConfig ? ".keys/portal.config.json (live)" : "portal/portal.config.example.json (demo values)"}`);
console.log(`Console account: ${cfg.username} / agent ${cfg.agentAddress}`);
console.log("Pairing secret written to .keys/portal.secret (server-side verification).");
