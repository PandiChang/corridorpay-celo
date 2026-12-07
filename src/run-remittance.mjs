// CorridorPay remittance flow — one order end to end:
//
//   intake -> balance check (read-only) -> indicative preview (free)
//          -> corridor policy gate -> firm quote (needs taker proof)
//          -> approval + swap payloads (printed for external signing)
//          -> payout of the received local currency to the external
//             recipient -> receipt written to the audit ledger.
//
// Default mode is a dry run: it performs every read-only step against live
// mainnet data, runs the policy gate on the live preview, and prints the
// exact payloads that WOULD be signed. Nothing is broadcast, because this
// repo never holds a private key — the activity wallet's owner signs in
// their own wallet app (see SIGNING.md checklist in the README).
//
// Usage:
//   node src/run-remittance.mjs [--corridor wCOP] [--amount 0.10]
//                               [--recipient 0x...] [--dry-run]

import { createPublicClient, http, erc20Abi, parseUnits, formatUnits } from 'viem';
import { celo } from 'viem/chains';
import {
  ACTIVITY_WALLET, ATTRIBUTION_TAG, CORRIDORS, DEFAULT_CORRIDOR, RECIPIENT_ADDRESS,
  RECIPIENT_LABEL, RPC_URL, SWAP_AMOUNT_USDT, USDT,
} from './config.mjs';
import { evaluateOrder, DEFAULT_POLICY } from './policy.mjs';
import { previewQuote } from './textile.mjs';
import { record, spentTodayUsdt } from './ledger.mjs';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const corridorKey = argOf('corridor', DEFAULT_CORRIDOR);
const amountStr = argOf('amount', SWAP_AMOUNT_USDT);
if (!/^\d+(\.\d+)?$/.test(amountStr)) {
  console.error(`Invalid --amount "${amountStr}": use a plain decimal like 0.10 (no exponents).`);
  process.exit(1);
}
const amountUsdt = Number(amountStr);
const recipient = argOf('recipient', RECIPIENT_ADDRESS);
const corridor = CORRIDORS[corridorKey];
if (!corridor) {
  console.error(`Unknown corridor ${corridorKey}. Listed corridors: ${Object.keys(CORRIDORS).join(', ')}`);
  process.exit(1);
}

const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });
const sellAmount = parseUnits(String(amountUsdt), USDT.decimals);

console.log('=== CorridorPay remittance (dry run — read-only) ===');
console.log(`Order: sell ${amountUsdt} ${USDT.symbol} -> ${corridor.symbol} (${corridor.country} corridor)`);
console.log(`Payout recipient: ${recipient} (${RECIPIENT_LABEL})`);
console.log(`Activity wallet: ${ACTIVITY_WALLET}  ·  Attribution tag: ${ATTRIBUTION_TAG}`);

// 1. Read-only balance check.
const [celoBal, usdtBal] = await Promise.all([
  pub.getBalance({ address: ACTIVITY_WALLET }),
  pub.readContract({ address: USDT.address, abi: erc20Abi, functionName: 'balanceOf', args: [ACTIVITY_WALLET] }),
]);
console.log(`Balances (live): ${formatUnits(celoBal, 18)} CELO · ${formatUnits(usdtBal, USDT.decimals)} ${USDT.symbol}`);
record({ type: 'balance_check', celo: formatUnits(celoBal, 18), usdt: formatUnits(usdtBal, USDT.decimals) });

// 2. Indicative preview — free, no wallet, no signature.
let preview = null;
try {
  preview = await previewQuote({ sellToken: USDT.address, buyToken: corridor.address, sellAmount });
} catch (err) {
  console.log(`Preview unavailable right now (${err.code ?? err.message}). Continuing with policy demo on order data only.`);
}
if (preview?.status === 'preview') {
  const out = formatUnits(BigInt(preview.buyAmount), corridor.decimals);
  console.log(`Indicative quote: ${amountUsdt} ${USDT.symbol} -> ~${out} ${corridor.symbol} (fee ${formatUnits(BigInt(preview.feeAmount), USDT.decimals)} ${USDT.symbol})`);
  record({ type: 'preview', corridor: corridorKey, sellAmount: sellAmount.toString(), buyAmount: preview.buyAmount });
} else if (preview) {
  console.log(`Preview status: ${preview.status} (${preview.reason ?? 'no reason given'})`);
}

// 3. Corridor policy gate. The preview rate doubles as the reference rate in
//    the dry run; in the live flow the firm rate is checked against it.
const previewRate = preview?.status === 'preview'
  ? Number(preview.buyAmount) / 10 ** corridor.decimals / amountUsdt
  : 0;
const policy = {
  ...DEFAULT_POLICY,
  recipientAllowlist: [RECIPIENT_ADDRESS],
  ownWallets: [ACTIVITY_WALLET],
};
const verdict = evaluateOrder(
  { corridor: corridorKey, amountUsdt, recipient },
  previewRate > 0 ? { previewRate, firmRate: previewRate, expiresAt: Date.now() + 60_000 } : null,
  { spentTodayUsdt: spentTodayUsdt() },
  policy,
);
console.log(`Policy verdict: ${verdict.decision.toUpperCase()} — ${verdict.reasons.join('; ')}`);
record({ type: 'policy_verdict', corridor: corridorKey, amountUsdt, recipient, ...verdict });

if (verdict.decision !== 'allow') {
  console.log('Order stopped at the policy gate. No payloads prepared.');
  process.exit(0);
}

// 4. What happens next in the live flow (payloads are built by the scripts):
console.log('\nNext steps (live flow, each payload printed for external signing):');
console.log('  0. Claim the event faucets (CELO + USD₮) into the activity wallet.');
console.log('  1. scripts/register-identity.mjs  — ERC-8004 identity registration.');
console.log('  2. scripts/swap-textile.mjs       — firm quote, approve, tagged swap.');
console.log('  3. scripts/pay-recipient.mjs      — pay the received local currency out.');
console.log('Dry run complete. Nothing was signed or broadcast.');
