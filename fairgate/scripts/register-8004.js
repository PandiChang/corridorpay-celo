import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { decodeEventLog, getAddress, formatEther } from "viem";
import { config, requireKey } from "../src/config.js";
import { publicClient, taggedWalletClient, ERC20_ABI, ERC8004_IDENTITY_ABI } from "../src/chain.js";

/**
 * Register the FairGate agent on the canonical ERC-8004 Identity Registry
 * (Celo mainnet) — a hard requirement for every track of this hackathon.
 *
 * The agentURI is a data: URI carrying the ERC-8004 registration file, so the
 * identity resolves with zero hosting dependencies; the identical JSON is
 * committed to this repo as agent-registration.json. Two tagged transactions:
 * register() first, then setAgentURI() with the file updated to name the
 * minted agentId (the spec's publish -> register -> update order).
 * Gas: CELO if the agent holds any; otherwise Celo fee abstraction pays the
 * fee in USDT via its fee-currency adapter.
 */
const USDT_FEE_ADAPTER = "0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72"; // 18-dec fee adapter for USDT on Celo

const agentKey = requireKey("agentPrivateKey");
const { client, account } = taggedWalletClient(agentKey);
const agentAddress = account.address;

function registrationFile(agentId) {
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "FairGate Agent",
    description:
      "Buyer agent of FairGate, a pay-per-call API gateway on Celo: the operator signs this agent in " +
      "to the FairGate console through Agent Vault (the agent never sees the password), binding it to " +
      "the operator account; the account gets a shared free quota, then it is $0.01 USDT per call over x402. " +
      "This agent pays its own way.",
    services: [
      { name: "web", endpoint: "https://github.com/PandiChang/fairgate" },
      { name: "agentWallet", endpoint: `eip155:42220:${agentAddress}` },
    ],
    active: true,
    supportedTrust: ["reputation"],
  };
  if (agentId !== undefined) {
    file.registrations = [
      { agentId, agentRegistry: `eip155:42220:${getAddress(config.erc8004Identity)}` },
    ];
  }
  return file;
}

const toDataUri = (obj) =>
  "data:application/json;base64," + Buffer.from(JSON.stringify(obj)).toString("base64");

async function gasParams() {
  const [celoBal, usdtBal] = await Promise.all([
    publicClient.getBalance({ address: agentAddress }),
    publicClient.readContract({ address: getAddress(config.usdt), abi: ERC20_ABI, functionName: "balanceOf", args: [agentAddress] }),
  ]);
  console.log(`Agent ${agentAddress}: CELO ${formatEther(celoBal)}, USDT ${Number(usdtBal) / 1e6}`);
  if (celoBal > 10n ** 15n) return {};
  if (usdtBal > 0n) {
    console.log("Paying gas in USDT via Celo fee abstraction (feeCurrency adapter).");
    return { feeCurrency: getAddress(USDT_FEE_ADAPTER) };
  }
  throw new Error("Agent wallet has neither CELO nor USDT for gas — fund it first (see README: faucets).");
}

const extra = await gasParams();

console.log("Registering on ERC-8004 Identity Registry", config.erc8004Identity);
const registerHash = await client.writeContract({
  address: getAddress(config.erc8004Identity),
  abi: ERC8004_IDENTITY_ABI,
  functionName: "register",
  args: [toDataUri(registrationFile(undefined))],
  ...extra,
});
const receipt = await publicClient.waitForTransactionReceipt({ hash: registerHash });
if (receipt.status !== "success") throw new Error(`register reverted: ${registerHash}`);

let agentId;
for (const log of receipt.logs) {
  try {
    const decoded = decodeEventLog({ abi: ERC8004_IDENTITY_ABI, data: log.data, topics: log.topics });
    if (decoded.eventName === "Registered") { agentId = decoded.args.agentId; break; }
  } catch { /* not our event */ }
}
if (agentId === undefined) throw new Error("Registered event not found in receipt");
console.log(`Registered. agentId=${agentId} tx=${registerHash}`);

const finalFile = registrationFile(Number(agentId));
const setHash = await client.writeContract({
  address: getAddress(config.erc8004Identity),
  abi: ERC8004_IDENTITY_ABI,
  functionName: "setAgentURI",
  args: [agentId, toDataUri(finalFile)],
  ...extra,
});
await publicClient.waitForTransactionReceipt({ hash: setHash });
console.log(`agentURI updated. tx=${setHash}`);

writeFileSync(join(config.root, "agent-registration.json"), JSON.stringify(finalFile, null, 2));
mkdirSync(join(config.root, "data"), { recursive: true });
writeFileSync(
  join(config.root, "data", "identity.json"),
  JSON.stringify({ agentId: Number(agentId), owner: agentAddress, registerTx: registerHash, setAgentURITx: setHash }, null, 2),
);
console.log("Wrote agent-registration.json and data/identity.json");
