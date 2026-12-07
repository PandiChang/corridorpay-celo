// Corridor policy engine — the "brain" of CorridorPay.
//
// Every remittance order must pass this gate before any funds move:
//   1. the corridor must be on the allowed list (a listed Track 1 corridor);
//   2. the amount must fit the single-order and daily caps;
//   3. the payout recipient must be on the allowlist (external recipients
//      the desk has agreed to pay — never the desk's own wallets);
//   4. the firm quote must not slip more than the cap versus the indicative
//      preview rate, and must not be expired.
// Pure function, no I/O: the same inputs always give the same verdict, and
// every rejection carries a human-readable reason for the audit ledger.

export const DEFAULT_POLICY = {
  // Track 1 listed corridors only (USD₮ <-> local stablecoin).
  allowedCorridors: ['cNGN', 'IDRX', 'wARS', 'wBRL', 'wMXN', 'wCOP'],
  // Caps are in USD₮ terms (the sell side of every order).
  maxSingleUsdt: 25,
  maxDailyUsdt: 100,
  // Slippage: firm quote may be at most this many bps worse than preview.
  maxSlippageBps: 50,
  // Recipients the desk will pay. Filled from config at runtime; the desk's
  // own wallets are refused separately below, even if misconfigured here.
  recipientAllowlist: [],
  // Wallets that must never receive a payout (self-payment is not a
  // remittance, and self-trading does not count for this track).
  ownWallets: [],
};

function deny(reasons) {
  return { decision: 'deny', reasons };
}

/**
 * @param {object} order  { corridor, amountUsdt (number), recipient }
 * @param {object} quote  { previewRate, firmRate, expiresAt (ms epoch) }
 *                        rates are buy-token units per 1 USD₮, as numbers.
 * @param {object} state  { spentTodayUsdt (number) }
 * @param {object} policy policy object (see DEFAULT_POLICY)
 * @param {number} now    ms epoch (injectable for tests)
 */
export function evaluateOrder(order, quote, state, policy = DEFAULT_POLICY, now = Date.now()) {
  const reasons = [];

  if (!policy.allowedCorridors.includes(order.corridor)) {
    reasons.push(`corridor ${order.corridor} is not on the allowed list`);
  }
  if (!(order.amountUsdt > 0)) {
    reasons.push('amount must be positive');
  }
  if (order.amountUsdt > policy.maxSingleUsdt) {
    reasons.push(`amount ${order.amountUsdt} USD₮ exceeds single-order cap ${policy.maxSingleUsdt}`);
  }
  if (state.spentTodayUsdt + order.amountUsdt > policy.maxDailyUsdt) {
    reasons.push(
      `daily cap exceeded: ${state.spentTodayUsdt} already spent + ${order.amountUsdt} > ${policy.maxDailyUsdt}`,
    );
  }

  const recipient = (order.recipient ?? '').toLowerCase();
  if (!recipient || !policy.recipientAllowlist.map((a) => a.toLowerCase()).includes(recipient)) {
    reasons.push(`recipient ${order.recipient} is not on the payout allowlist`);
  }
  if (policy.ownWallets.map((a) => a.toLowerCase()).includes(recipient)) {
    reasons.push('recipient is one of the desk\'s own wallets — self-payment never counts');
  }

  if (quote) {
    if (quote.expiresAt && now > quote.expiresAt) {
      reasons.push('firm quote is expired');
    }
    if (quote.previewRate > 0 && quote.firmRate > 0) {
      const slipBps = Math.round(((quote.previewRate - quote.firmRate) / quote.previewRate) * 10_000);
      if (slipBps > policy.maxSlippageBps) {
        reasons.push(`quote slippage ${slipBps} bps exceeds cap ${policy.maxSlippageBps} bps`);
      }
    }
  } else {
    reasons.push('no firm quote attached');
  }

  if (reasons.length > 0) return deny(reasons);
  return { decision: 'allow', reasons: ['all corridor policy checks passed'] };
}
