import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { writeFileSync, readFileSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { config } from "../src/config.js";

// Generates the two wallets FairGate runs on:
//  - SERVICE wallet (.keys/service.key): the x402 PayTo; receives payments
//    and submits settlement transactions.
//  - BUYER AGENT wallet (.keys/agent.key): the demo buyer agent; owns the
//    ERC-8004 identity, signs API requests, pays x402 calls.
// Both keys are pipeline-held (generated here, 0600, gitignored) — no
// human secret is involved on the Track 2 path.
for (const name of ["service", "agent"]) {
  const path = join(config.root, ".keys", `${name}.key`);
  if (existsSync(path)) {
    const key = readFileSync(path, "utf8").trim();
    console.log(`${name}.key already exists — not overwriting.`);
    console.log(`${name} wallet:`, privateKeyToAccount(key).address);
  } else {
    const key = generatePrivateKey();
    writeFileSync(path, key + "\n");
    chmodSync(path, 0o600);
    console.log(`${name} wallet created:`, privateKeyToAccount(key).address);
    console.log(`Key written to .keys/${name}.key (0600, gitignored).`);
  }
}
