// Payout leg: transfer the local currency received from the Textile swap
// to the external recipient. Prints the transfer payload (with attribution
// suffix) for external signing; --verify records the evidence.
//
// The payout has its OWN policy gate (evaluatePayout): the amount is in
// local currency, so it is converted to a USD₮ equivalent with a live
// Textile preview and checked against the same single/daily caps.
//
// Usage:
//   node scripts/pay-recipient.mjs [--corridor wCOP] [--amount <local units>]
//       -> if --amount is omitted, pays out the full local-token balance of
//          the activity wallet (the normal case right after the swap)
//   node scripts/pay-recipient.mjs --verify <txHash>

import { createPublicClient, http, erc20Abi, encodeFunctionData, parseUnits, formatUnits } from 'viem';
import { celo } from 'viem/chains';
import {
  ACTIVITY_WALLET, ATTRIBUTION_TAG, CORRIDORS, DEFAULT_CORRIDOR, RECIPIENT_ADDRESS,
  RECIPIENT_LABEL, RPC_URL, CELOSCAN, USDT,
} from '../src/config.mjs';
import { appendSuffix } from '../src/attribution.mjs';
import { evaluatePayout, DEFAULT_POLICY } from '../src/policy.mjs';
import { previewQuote } from '../src/textile.mjs';
import { record, readAll, spentTodayUsdt } from '../src/ledger.mjs';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const corridorKey = argOf('corridor', DEFAULT_CORRIDOR);
const corridor = CORRIDORS[corridorKey];
if (!corridor) {
  console.error(`Unknown corridor ${corridorKey}. Listed corridors: ${Object.keys(CORRIDORS).join(', ')}`);
  process.exit(1);
}
const recipient = argOf('recipient', RECIPIENT_ADDRESS);
const recipientLabel = recipient.toLowerCase() === RECIPIENT_ADDRESS.toLowerCase()
  ? RECIPIENT_LABEL
  : 'external recipient (custom address)';
const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });

const verifyIdx = args.indexOf('--verify');
if (verifyIdx >= 0) {
  const txHash = args[verifyIdx + 1];
  const receipt = await pub.getTransactionReceipt({ hash: txHash });
  const prepared = [...readAll()].reverse().find((e) => e.type === 'payload_prepared' && e.step === 'payout');
  console.log(`Payout tx ${txHash}: status ${receipt.status}`);
  console.log(`Evidence: ${CELOSCAN}/tx/${txHash}`);
  record({
    type: 'payout_broadcast', txHash, corridor: corridor.symbol, recipient,
    usdtEquivalent: prepared?.usdtEquivalent, evidence: `${CELOSCAN}/tx/${txHash}`,
  });
  process.exit(receipt.status === 'success' ? 0 : 1);
}

const balance = await pub.readContract({
  address: corridor.address, abi: erc20Abi, functionName: 'balanceOf', args: [ACTIVITY_WALLET],
});
const amountArg = argOf('amount', null);
if (amountArg !== null && !/^\d+(\.\d+)?$/.test(amountArg)) {
  console.error(`Invalid --amount "${amountArg}": use a plain decimal (no exponents).`);
  process.exit(1);
}
const amount = amountArg ? parseUnits(amountArg, corridor.decimals) : balance;
if (amount <= 0n) {
  console.log(`Nothing to pay: activity wallet holds ${formatUnits(balance, corridor.decimals)} ${corridor.symbol}. Run the swap first.`);
  process.exit(2);
}
if (amount > balance) {
  console.log(`Amount ${formatUnits(amount, corridor.decimals)} exceeds balance ${formatUnits(balance, corridor.decimals)} ${corridor.symbol}.`);
  process.exit(2);
}

// Convert to a USD₮ equivalent with a live preview (sell local -> buy USD₮),
// so the payout is checked against the same caps as swaps.
let usdtEquivalent = 0;
try {
  const pv = await previewQuote({ sellToken: corridor.address, buyToken: USDT.address, sellAmount: amount });
  if (pv?.status === 'preview') usdtEquivalent = Number(pv.buyAmount) / 10 ** USDT.decimals;
} catch { /* handled by the gate below: equivalent stays 0 and is refused */ }

const policy = { ...DEFAULT_POLICY, recipientAllowlist: [RECIPIENT_ADDRESS], ownWallets: [ACTIVITY_WALLET] };
const gate = evaluatePayout(
  {
    corridor: corridor.symbol,
    amountLocal: Number(formatUnits(amount, corridor.decimals)),
    usdtEquivalent,
    recipient,
  },
  { spentTodayUsdt: spentTodayUsdt() },
  policy,
);
console.log(`Payout policy gate: ${gate.decision.toUpperCase()} — ${gate.reasons.join('; ')}`);
if (gate.decision !== 'allow') process.exit(1);

const data = appendSuffix(
  encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, amount] }),
  ATTRIBUTION_TAG,
);
console.log('=== Payout — payload for external signing ===');
console.log(`From (activity wallet): ${ACTIVITY_WALLET}`);
console.log(`Token: ${corridor.symbol} ${corridor.address}`);
console.log(`Pay: ${formatUnits(amount, corridor.decimals)} ${corridor.symbol} -> ${recipient} (${recipientLabel})`);
console.log(`Calldata (with ERC-8021 attribution suffix ${ATTRIBUTION_TAG}):`);
console.log(data);
record({
  type: 'payload_prepared', step: 'payout', corridor: corridor.symbol,
  amount: amount.toString(), usdtEquivalent, recipient,
});
console.log('\nSign and broadcast from the activity wallet, then run:');
console.log('  node scripts/pay-recipient.mjs --verify <txHash>');
