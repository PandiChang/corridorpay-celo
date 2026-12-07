// Payout leg: transfer the local currency received from the Textile swap
// to the external recipient. Prints the transfer payload (with attribution
// suffix) for external signing; --verify records the evidence.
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
  RECIPIENT_LABEL, RPC_URL, CELOSCAN,
} from '../src/config.mjs';
import { appendSuffix } from '../src/attribution.mjs';
import { evaluateOrder, DEFAULT_POLICY } from '../src/policy.mjs';
import { record, spentTodayUsdt } from '../src/ledger.mjs';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const corridor = CORRIDORS[argOf('corridor', DEFAULT_CORRIDOR)];
const recipient = argOf('recipient', RECIPIENT_ADDRESS);
const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });

const verifyIdx = args.indexOf('--verify');
if (verifyIdx >= 0) {
  const txHash = args[verifyIdx + 1];
  const receipt = await pub.getTransactionReceipt({ hash: txHash });
  console.log(`Payout tx ${txHash}: status ${receipt.status}`);
  console.log(`Evidence: ${CELOSCAN}/tx/${txHash}`);
  record({ type: 'payout_broadcast', txHash, corridor: corridor.symbol, recipient, evidence: `${CELOSCAN}/tx/${txHash}` });
  process.exit(receipt.status === 'success' ? 0 : 1);
}

// Policy re-check for the payout leg itself (allowlisted, external).
const policy = { ...DEFAULT_POLICY, recipientAllowlist: [RECIPIENT_ADDRESS], ownWallets: [ACTIVITY_WALLET] };
const gate = evaluateOrder(
  { corridor: corridor.symbol, amountUsdt: 0.000001, recipient },
  { previewRate: 1, firmRate: 1, expiresAt: Date.now() + 60_000 },
  { spentTodayUsdt: spentTodayUsdt() },
  policy,
);
if (gate.decision !== 'allow' || recipient.toLowerCase() === ACTIVITY_WALLET.toLowerCase()) {
  console.log(`Payout refused by policy: ${gate.reasons.join('; ')}`);
  process.exit(1);
}

const balance = await pub.readContract({
  address: corridor.address, abi: erc20Abi, functionName: 'balanceOf', args: [ACTIVITY_WALLET],
});
const amountArg = argOf('amount', null);
const amount = amountArg ? parseUnits(amountArg, corridor.decimals) : balance;
if (amount <= 0n) {
  console.log(`Nothing to pay: activity wallet holds ${formatUnits(balance, corridor.decimals)} ${corridor.symbol}. Run the swap first.`);
  process.exit(2);
}
if (amount > balance) {
  console.log(`Amount ${formatUnits(amount, corridor.decimals)} exceeds balance ${formatUnits(balance, corridor.decimals)} ${corridor.symbol}.`);
  process.exit(2);
}

const data = appendSuffix(
  encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, amount] }),
  ATTRIBUTION_TAG,
);
console.log('=== Payout — payload for external signing ===');
console.log(`From (activity wallet): ${ACTIVITY_WALLET}`);
console.log(`Token: ${corridor.symbol} ${corridor.address}`);
console.log(`Pay: ${formatUnits(amount, corridor.decimals)} ${corridor.symbol} -> ${recipient} (${RECIPIENT_LABEL})`);
console.log(`Calldata (with ERC-8021 attribution suffix ${ATTRIBUTION_TAG}):`);
console.log(data);
record({ type: 'payload_prepared', step: 'payout', corridor: corridor.symbol, amount: amount.toString(), recipient });
console.log('\nSign and broadcast from the activity wallet, then run:');
console.log('  node scripts/pay-recipient.mjs --verify <txHash>');
