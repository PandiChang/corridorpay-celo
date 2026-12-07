import { verifyAgentHeaders } from "./auth.js";
import { accountForAgent } from "./pairing.js";
import { freeRemaining, consumeFree, recordPaid } from "./quota.js";
import { requirePayment } from "./x402.js";
import { config } from "./config.js";

/**
 * The FairGate gate — who gets served, who pays.
 *
 * Policy, enforced in order:
 *  1. No/invalid agent signature        -> 401 (the request must be signed
 *     by the key that owns the agent's ERC-8004 identity).
 *  2. Signed agent, but not bound to an operator account -> 403. Binding
 *     happens exactly one way: the operator stores the console login in
 *     their Agent Vault, the agent signs in to the console THROUGH the
 *     vault proxy (mock tokens only — it never sees the password), reads
 *     the pairing code off the dashboard and presents it here.
 *  3. Bound agent, account has free quota left -> served free. The quota
 *     belongs to the ACCOUNT: every agent key the operator binds draws
 *     from the same pool, so a fresh key earns no fresh free calls.
 *  4. Quota exhausted -> x402 payment ($0.01 USDT per call), settled
 *     on-chain to the service's PayTo wallet.
 */
export async function agentAuth(req, res, next) {
  const verdict = await verifyAgentHeaders({
    address: req.headers["x-agent-address"],
    timestamp: req.headers["x-agent-timestamp"],
    nonce: req.headers["x-agent-nonce"],
    signature: req.headers["x-agent-signature"],
    method: req.method,
    path: req.originalUrl,
  });
  if (!verdict.ok) {
    return res.status(401).json({
      error: "agent_authentication_failed",
      message:
        `${verdict.error}. Sign the request with your ERC-8004 agent key ` +
        "(x-agent-address / x-agent-timestamp / x-agent-nonce / x-agent-signature over " +
        '"FairGate request v1\\n<timestamp>\\n<METHOD>\\n<path>\\n<nonce>") and retry.',
    });
  }
  req.agent = { address: verdict.address };
  return next();
}

/** Like agentAuth, plus the agent must be bound to an operator account. */
export async function boundAgentAuth(req, res, next) {
  return agentAuth(req, res, () => {
    const account = accountForAgent(req.agent.address);
    if (!account) {
      return res.status(403).json({
        error: "agent_not_bound",
        message:
          "This agent key is not bound to an operator account. The operator stores the FairGate " +
          `console login in their Agent Vault; the agent signs in at ${config.consoleUrl} through ` +
          "the vault proxy (it never sees the password), reads the pairing code from the dashboard " +
          "and presents it via POST /api/v1/pair. Then retry.",
      });
    }
    req.agent.account = account;
    return next();
  });
}

export function quotaOrPay(description) {
  const pay = requirePayment(description);
  return (req, res, next) => {
    const accountKey = req.agent.account.id;
    if (freeRemaining(accountKey) > 0) {
      const left = consumeFree(accountKey, req.agent.address);
      req.billing = { mode: "free-quota", account: accountKey, freeRemainingAfter: left };
      return next();
    }
    return pay(req, res, () => {
      recordPaid(accountKey, req.agent.address);
      req.billing = { mode: "x402", account: accountKey, txHash: req.payment.txHash, payer: req.payment.from };
      return next();
    });
  };
}
