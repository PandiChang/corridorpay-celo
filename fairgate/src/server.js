import express from "express";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { formatUnits, getAddress } from "viem";
import { config } from "./config.js";
import { publicClient, ERC20_ABI } from "./chain.js";
import { agentAuth, boundAgentAuth, quotaOrPay } from "./gate.js";
import { bindAgent, accountForAgent, agentsForAccount } from "./pairing.js";
import { serviceAddress } from "./x402.js";

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => res.json({ ok: true }));

app.get("/", (_req, res) => {
  res.json({
    name: "FairGate",
    tagline: "One account, one quota — sign in through the vault, pay per call.",
    what:
      "A pay-per-call API gateway for the agent economy. Buyer agents sign in to the operator " +
      "console through Agent Vault — they fill the login form with mock tokens and never see the " +
      "password — which binds their ERC-8004 identity to the operator's account. The account, not " +
      "the key, carries the free quota; past it, every call is $0.01 USDT over x402 on Celo mainnet, " +
      "settled to the service's vault wallet.",
    policy: {
      whoGetsServed:
        "Agents signed with their ERC-8004 key AND bound to an operator account via the Agent Vault console sign-in.",
      freeQuota: `${config.freeQuotaPerAccountPerDay} free calls per operator account per day (shared across every agent key bound to the account)`,
      afterQuota: `$${Number(config.priceUsdtBaseUnits) / 1e6} USDT per call via x402 (EIP-3009, Celo mainnet)`,
      payTo: serviceAddress(),
      console: config.consoleUrl,
      attributionCodes: [process.env.LOOPS_ATTRIBUTION_CODE, config.attributionCode].filter(Boolean),
    },
    endpoints: {
      brief: "GET /api/v1/brief (signed + bound, gated)",
      pair: "POST /api/v1/pair (signed; body { code } from the console dashboard)",
      whoami: "GET /api/v1/whoami (signed)",
      policy: "GET /api/v1/policy",
      console: "GET /console (the operator console website)",
    },
  });
});

app.get("/api/v1/policy", (_req, res) => {
  res.json({
    freeQuotaPerAccountPerDay: config.freeQuotaPerAccountPerDay,
    priceUsdt: Number(config.priceUsdtBaseUnits) / 1e6,
    asset: getAddress(config.usdt),
    network: config.network,
    payTo: serviceAddress(),
    consoleUrl: config.consoleUrl,
    signInVia: "Agent Vault (agentvault.io) — mock tokens in, real password never leaves the vault",
  });
});

// The operator console: a plain website with a login form. Buyer agents
// reach it through the Agent Vault proxy; humans can open it directly.
// The built page (portal/console.html) is produced by scripts/build-portal.js.
app.get("/console", (_req, res) => {
  const p = join(config.root, "portal", "console.html");
  if (!existsSync(p)) {
    return res.status(503).type("text/plain").send(
      "Console not built yet. Run: node scripts/build-portal.js (see portal/README in the repo).",
    );
  }
  res.type("html").send(readFileSync(p, "utf8"));
});

app.get("/api/v1/whoami", agentAuth, (req, res) => {
  const account = accountForAgent(req.agent.address);
  res.json({
    agentAddress: req.agent.address,
    bound: Boolean(account),
    account: account ? { id: account.id, name: account.name } : null,
  });
});

// Pairing: the agent presents the code it read off the console dashboard
// after signing in through Agent Vault. The request itself is signed, and
// the code is derived per (account, agent address), so a code only ever
// binds the agent it was displayed for.
app.post("/api/v1/pair", agentAuth, (req, res) => {
  const account = bindAgent(req.body?.code, req.agent.address);
  if (!account) {
    return res.status(400).json({
      error: "pairing_code_mismatch",
      message: "That code does not match this agent address for any operator account. Sign in to the console through Agent Vault and read the code from the dashboard.",
    });
  }
  return res.json({ bound: true, account: { id: account.id, name: account.name }, agentAddress: req.agent.address });
});

const BRIEF_DESCRIPTION =
  "FairGate Celo chain brief: live block, gas price and USDT supply for agent decision-making. " +
  `Builder code ${config.attributionCode}.`;

app.get("/api/v1/brief", boundAgentAuth, quotaOrPay(BRIEF_DESCRIPTION), async (req, res) => {
  try {
    const [block, gasPrice, usdtSupply] = await Promise.all([
      publicClient.getBlockNumber(),
      publicClient.getGasPrice(),
      publicClient.readContract({ address: getAddress(config.usdt), abi: ERC20_ABI, functionName: "totalSupply" }),
    ]);
    res.json({
      brief: {
        chain: "celo-mainnet",
        block: block.toString(),
        gasPriceWei: gasPrice.toString(),
        usdtTotalSupply: formatUnits(usdtSupply, 6),
        generatedAt: new Date().toISOString(),
      },
      caller: {
        agentAddress: req.agent.address,
        account: req.agent.account.id,
        accountName: req.agent.account.name,
        boundAgentsForAccount: agentsForAccount(req.agent.account.id).length,
      },
      billing: req.billing,
    });
  } catch (e) {
    res.status(503).json({ error: "chain_read_failed", message: String(e.shortMessage || e.message || e) });
  }
});

// The ERC-8004 registration file of the FairGate buyer agent, served for convenience.
app.get("/.well-known/agent-registration.json", (_req, res) => {
  const p = join(config.root, "agent-registration.json");
  if (!existsSync(p)) return res.status(404).json({ error: "not published yet" });
  res.type("application/json").send(readFileSync(p, "utf8"));
});

app.listen(config.port, () => {
  console.log(`FairGate listening on :${config.port}`);
  console.log(`PayTo (service wallet): ${serviceAddress()}`);
  console.log(`Console: ${config.consoleUrl}`);
  console.log(`Attribution codes: ${[process.env.LOOPS_ATTRIBUTION_CODE, config.attributionCode].filter(Boolean).join(", ")}`);
});
