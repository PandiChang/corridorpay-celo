import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { formatEther, getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { config } from "../src/config.js";
import { publicClient, ERC20_ABI, ERC8004_IDENTITY_ABI } from "../src/chain.js";
import { accountForAgent, agentsForAccount, ACCOUNTS } from "../src/pairing.js";

async function balances(label, address) {
  const [celo, usdt] = await Promise.all([
    publicClient.getBalance({ address }),
    publicClient.readContract({ address: getAddress(config.usdt), abi: ERC20_ABI, functionName: "balanceOf", args: [address] }),
  ]);
  console.log(`${label} ${address}: CELO ${formatEther(celo)}, USDT ${Number(usdt) / 1e6}`);
}

if (config.servicePrivateKey) {
  await balances("Service (PayTo):", privateKeyToAccount(config.servicePrivateKey).address);
}
for (const [label, key] of [["Agent", config.agentPrivateKey], ["Agent2", config.agent2PrivateKey]]) {
  if (!key) continue;
  const address = privateKeyToAccount(key).address;
  await balances(`${label}:`, address);
  const account = accountForAgent(address);
  console.log(`${label} binding:`, account ? `bound to account "${account.id}"` : "not bound (pair via the console + Agent Vault sign-in)");
}

for (const account of ACCOUNTS) {
  const agents = agentsForAccount(account.id);
  if (agents.length) console.log(`Account ${account.id}: ${agents.length} bound agent(s): ${agents.join(", ")}`);
}

const idPath = join(config.root, "data", "identity.json");
if (existsSync(idPath)) {
  const { agentId } = JSON.parse(readFileSync(idPath, "utf8"));
  const owner = await publicClient.readContract({
    address: getAddress(config.erc8004Identity), abi: ERC8004_IDENTITY_ABI, functionName: "ownerOf", args: [BigInt(agentId)],
  });
  console.log(`ERC-8004 agentId ${agentId} owner: ${owner}`);
}
