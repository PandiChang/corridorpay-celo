// Textile FX conversion — the heart of the remittance.
//
// Flow (keyless, per docs.textilecredit.com/guides/swap-from-a-script):
//   preview (free) -> policy gate -> TakerControl proof (signed externally
//   by the activity wallet) -> firm quote -> approve payload -> swap payload
//   with our ERC-8021 attribution tag appended -> broadcast externally ->
//   report the hash back to Textile -> status read-back.
//
// This script never holds a key and never broadcasts. It prints each
// payload for the wallet owner to sign/send, and verifies receipts.
//
// Usage:
//   node scripts/swap-textile.mjs [--corridor wCOP] [--amount 0.10]
//       -> preview + policy + prints the TakerControl payload to sign
//   node scripts/swap-textile.mjs --proof proof.json
//       -> requests the firm quote, prints approve + swap payloads
//   node scripts/swap-textile.mjs --verify <txHash> --rfq <rfqId>
//       -> checks the receipt, reports the fill to Textile, logs evidence

import { createPublicClient, http, erc20Abi, parseUnits, formatUnits } from 'viem';
import { celo } from 'viem/chains';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTIVITY_WALLET, ATTRIBUTION_TAG, CORRIDORS, DEFAULT_CORRIDOR, RPC_URL,
  SWAP_AMOUNT_USDT, USDT, CELOSCAN, RECIPIENT_ADDRESS,
} from '../src/config.mjs';
import { previewQuote, requestFirmQuote, buildTakerControlPayload, prepareSwapTx, prepareApprovalTx, submitFill, rfqStatus } from '../src/textile.mjs';
import { evaluateOrder, DEFAULT_POLICY } from '../src/policy.mjs';
import { record, spentTodayUsdt } from '../src/ledger.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const corridor = CORRIDORS[argOf('corridor', DEFAULT_CORRIDOR)];
const amountUsdt = Number(argOf('amount', SWAP_AMOUNT_USDT));
const sellAmount = parseUnits(String(amountUsdt), USDT.decimals);
const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });

// --- verify mode -----------------------------------------------------------
const verifyIdx = args.indexOf('--verify');
if (verifyIdx >= 0) {
  const txHash = args[verifyIdx + 1];
  const rfqId = argOf('rfq', null);
  const receipt = await pub.getTransactionReceipt({ hash: txHash });
  console.log(`Swap tx ${txHash}: status ${receipt.status}`);
  console.log(`Evidence: ${CELOSCAN}/tx/${txHash}`);
  record({ type: 'swap_broadcast', txHash, amountUsdt, evidence: `${CELOSCAN}/tx/${txHash}` });
  if (rfqId) {
    const quoteFile = join(root, 'ledger', `quote-${rfqId}.json`);
    if (existsSync(quoteFile)) {
      const { claimToken } = JSON.parse(readFileSync(quoteFile, 'utf8'));
      try {
        await submitFill(rfqId, claimToken, txHash);
        const status = await rfqStatus(rfqId, claimToken);
        console.log(`Textile fill status: ${status.status}`);
        record({ type: 'fill_status', rfqId, status: status.status });
      } catch (err) {
        console.log(`Fill report failed (the on-chain swap still stands): ${err.message}`);
      }
    }
  }
  process.exit(receipt.status === 'success' ? 0 : 1);
}

// --- preview + policy ------------------------------------------------------
const preview = await previewQuote({ sellToken: USDT.address, buyToken: corridor.address, sellAmount });
if (preview?.status !== 'preview') {
  console.log(`No indicative price right now: ${preview?.status} ${preview?.reason ?? ''}`);
  process.exit(3);
}
const previewRate = Number(preview.buyAmount) / 10 ** corridor.decimals / amountUsdt;
console.log(`Indicative: ${amountUsdt} ${USDT.symbol} -> ~${formatUnits(BigInt(preview.buyAmount), corridor.decimals)} ${corridor.symbol}`);

const policy = { ...DEFAULT_POLICY, recipientAllowlist: [RECIPIENT_ADDRESS], ownWallets: [ACTIVITY_WALLET] };
const preCheck = evaluateOrder(
  { corridor: corridor.symbol, amountUsdt, recipient: RECIPIENT_ADDRESS },
  { previewRate, firmRate: previewRate, expiresAt: Date.now() + 60_000 },
  { spentTodayUsdt: spentTodayUsdt() },
  policy,
);
console.log(`Policy pre-check: ${preCheck.decision.toUpperCase()} — ${preCheck.reasons.join('; ')}`);
if (preCheck.decision !== 'allow') process.exit(1);

// --- firm quote -------------------------------------------------------------
const proofPath = argOf('proof', null);
if (!proofPath) {
  const nonce = '0x' + randomBytes(32).toString('hex');
  const issuedAt = Date.now();
  const payload = buildTakerControlPayload(ACTIVITY_WALLET, nonce, issuedAt);
  console.log('\nKeyless firm quotes need a TakerControl proof signed by the activity wallet.');
  console.log('Sign this EIP-712 payload in the wallet app (typed data / signTypedData),');
  console.log('save {"nonce","issuedAt","signature"} to a file, then re-run with --proof <file>.');
  console.log('The proof is fresh for ~60 s per signature; a verified proof covers this');
  console.log('wallet+chain for ~12 h. It moves nothing and approves nothing.');
  console.log(JSON.stringify(payload, null, 2));
  record({ type: 'taker_proof_requested', nonce, issuedAt });
  process.exit(0);
}

const proof = JSON.parse(readFileSync(proofPath, 'utf8'));
const firm = await requestFirmQuote({
  sellToken: USDT.address, buyToken: corridor.address, sellAmount,
  taker: ACTIVITY_WALLET,
  takerProof: { nonce: proof.nonce, issuedAt: proof.issuedAt, signature: proof.signature },
});
if (firm.status === 'no_quote' || !firm.quote) {
  console.log(`No firm quote: ${firm.status} ${firm.reason ?? ''}. Nothing was spent.`);
  process.exit(3);
}
const { rfqId, claimToken, quote } = firm;
writeFileSync(join(root, 'ledger', `quote-${rfqId}.json`), JSON.stringify(firm, null, 2));
const firmRate = Number(quote.buyAmount) / 10 ** corridor.decimals / amountUsdt;
const gate = evaluateOrder(
  { corridor: corridor.symbol, amountUsdt, recipient: RECIPIENT_ADDRESS },
  { previewRate, firmRate, expiresAt: Date.parse(quote.expiresAt) },
  { spentTodayUsdt: spentTodayUsdt() },
  policy,
);
console.log(`Firm quote ${rfqId}: pay ${formatUnits(BigInt(quote.takerPays), USDT.decimals)} ${USDT.symbol}, receive ${formatUnits(BigInt(quote.buyAmount), corridor.decimals)} ${corridor.symbol}`);
console.log(`Policy gate on firm quote: ${gate.decision.toUpperCase()} — ${gate.reasons.join('; ')}`);
record({ type: 'firm_quote', rfqId, takerPays: quote.takerPays, buyAmount: quote.buyAmount, gate: gate.decision });
if (gate.decision !== 'allow') process.exit(1);

const approval = prepareApprovalTx(firm);
const swap = prepareSwapTx(firm, ATTRIBUTION_TAG);
console.log('\n=== Payloads for external signing (activity wallet) ===');
if (approval) console.log(`1) APPROVE  to=${approval.to}\n   data=${approval.data}`);
console.log(`${approval ? '2' : '1'}) SWAP (tag ${ATTRIBUTION_TAG} appended)  to=${swap.to}\n   data=${swap.data}`);
console.log(`Quote expires at ${quote.expiresAt} — if the approval runs past it, re-run for a fresh quote.`);
console.log(`After broadcasting the swap, run: node scripts/swap-textile.mjs --verify <txHash> --rfq ${rfqId}`);
