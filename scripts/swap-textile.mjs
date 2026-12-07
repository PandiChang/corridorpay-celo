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

import { createPublicClient, http, erc20Abi, encodeFunctionData, parseUnits, formatUnits } from 'viem';
import { celo } from 'viem/chains';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTIVITY_WALLET, ATTRIBUTION_TAG, CORRIDORS, DEFAULT_CORRIDOR, RPC_URL,
  SWAP_AMOUNT_USDT, USDT, CELOSCAN, RECIPIENT_ADDRESS, TEXTILE_REACTOR, TEXTILE_API_KEY, CHAIN_ID,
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
const corridorKey = argOf('corridor', DEFAULT_CORRIDOR);
const corridor = CORRIDORS[corridorKey];
if (!corridor) {
  console.error(`Unknown corridor ${corridorKey}. Listed corridors: ${Object.keys(CORRIDORS).join(', ')}`);
  process.exit(1);
}
const amountStr = argOf('amount', SWAP_AMOUNT_USDT);
if (!/^\d+(\.\d+)?$/.test(amountStr)) {
  console.error(`Invalid --amount "${amountStr}": use a plain decimal like 0.10 (no exponents).`);
  process.exit(1);
}
const amountUsdt = Number(amountStr);
const sellAmount = parseUnits(amountStr, USDT.decimals);
const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });

const approveCalldata = (spender, amount) =>
  encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] });

// --- pre-approve mode --------------------------------------------------------
// Firm quotes live ~60 s — far too short to fit "approve, wait for it to
// mine, then swap" inside one window with a human signing. The Celo docs'
// own guidance is to approve AHEAD: this mode prints an approval of the
// order amount to the standard Textile reactor, to be signed before any
// quote is requested. The quote-time flow then only needs the swap itself.
if (args.includes('--preapprove')) {
  console.log('=== Pre-approval — payload for external signing (do this BEFORE requesting a quote) ===');
  console.log(`Token: ${USDT.symbol} ${USDT.address}`);
  console.log(`Approve: ${TEXTILE_REACTOR} (Textile LimitOrderReactor) may spend ${amountStr} ${USDT.symbol}`);
  console.log(`Calldata: ${approveCalldata(TEXTILE_REACTOR, sellAmount)}`);
  console.log('Note: if a quote arrives with a different spender (vault-executor quotes),');
  console.log('a fresh in-window approval for that spender will be printed by the quote flow.');
  record({ type: 'payload_prepared', step: 'preapprove', spender: TEXTILE_REACTOR, amount: amountStr });
  process.exit(0);
}

// --- publish mode guard ------------------------------------------------------
// --publish is the signing-page fallback: the Textile API sends no CORS
// headers at all (preflight 404, no ACAO), so no browser can ever call it
// directly — the pipeline fetches the firm quote server-side and publishes
// a validated payload file the page can read back. Keyless firm requests
// need a TakerControl proof fresh within 60 s, which cannot survive a
// human relay, so publish mode requires an API key (with a key, no proof
// is checked at all — see docs.textilecredit.com/api/v2/authentication).
if (args.includes('--publish') && !TEXTILE_API_KEY) {
  console.error('--publish needs TEXTILE_API_KEY (a Textile live API key, tx_live_…).');
  console.error('Get one self-serve: open https://app.textilecredit.com/s/api-keys , sign in');
  console.error('with any wallet, confirm an email (one short form), create a Live key, then run:');
  console.error('  TEXTILE_API_KEY=tx_live_… node scripts/swap-textile.mjs --publish --amount 1.00');
  process.exit(2);
}

// --- verify mode -----------------------------------------------------------
const verifyIdx = args.indexOf('--verify');
if (verifyIdx >= 0) {
  const txHash = args[verifyIdx + 1];
  const rfqId = argOf('rfq', null);
  const receipt = await pub.getTransactionReceipt({ hash: txHash });
  console.log(`Swap tx ${txHash}: status ${receipt.status}`);
  console.log(`Evidence: ${CELOSCAN}/tx/${txHash}`);
  if (rfqId) {
    const quoteFile = join(root, 'ledger', `quote-${rfqId}.json`);
    if (existsSync(quoteFile)) {
      const stored = JSON.parse(readFileSync(quoteFile, 'utf8'));
      const { claimToken } = stored;
      // Account the ACTUAL debit from the quote, not a CLI-supplied number.
      const actualUsdt = Number(formatUnits(BigInt(stored.quote.takerPays), USDT.decimals));
      record({ type: 'swap_broadcast', txHash, rfqId, amountUsdt: actualUsdt, evidence: `${CELOSCAN}/tx/${txHash}` });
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

// --- publish mode: firm quote here, payload for the signing page -----------
if (args.includes('--publish')) {
  const firmP = await requestFirmQuote({
    sellToken: USDT.address, buyToken: corridor.address, sellAmount,
    taker: ACTIVITY_WALLET, // keyed request: no takerProof (the key vouches for the taker)
  });
  if (firmP.status === 'no_quote' || !firmP.quote) {
    console.log(`No firm quote: ${firmP.status} ${firmP.reason ?? ''}. Nothing was spent — re-run to try again.`);
    process.exit(3);
  }
  const { rfqId: pRfqId, quote: pQuote } = firmP;
  if (BigInt(pQuote.takerPays) > sellAmount) {
    console.log(`Quote rejected: takerPays ${pQuote.takerPays} exceeds the requested sellAmount ${sellAmount}. Nothing was spent.`);
    process.exit(1);
  }
  // The full response (incl. claimToken) stays LOCAL — the claim token is a
  // credential for this RFQ and must never enter the public payload file.
  writeFileSync(join(root, 'ledger', `quote-${pRfqId}.json`), JSON.stringify(firmP, null, 2));
  const pRate = Number(pQuote.buyAmount) / 10 ** corridor.decimals / amountUsdt;
  const pGate = evaluateOrder(
    { corridor: corridor.symbol, amountUsdt, recipient: RECIPIENT_ADDRESS },
    { previewRate, firmRate: pRate, expiresAt: Date.parse(pQuote.expiresAt) },
    { spentTodayUsdt: spentTodayUsdt() },
    policy,
  );
  console.log(`Firm quote ${pRfqId}: pay ${formatUnits(BigInt(pQuote.takerPays), USDT.decimals)} ${USDT.symbol}, receive ${formatUnits(BigInt(pQuote.buyAmount), corridor.decimals)} ${corridor.symbol}`);
  console.log(`Policy gate on firm quote: ${pGate.decision.toUpperCase()} — ${pGate.reasons.join('; ')}`);
  record({ type: 'firm_quote', rfqId: pRfqId, takerPays: pQuote.takerPays, buyAmount: pQuote.buyAmount, gate: pGate.decision, via: 'publish' });
  if (pGate.decision !== 'allow') process.exit(1);

  const pMsLeft = Date.parse(pQuote.expiresAt) - Date.now();
  console.log(`Quote TTL observed: ${Math.round(pMsLeft / 1000)}s remaining at publish time.`);
  if (!Number.isFinite(pMsLeft) || pMsLeft < 45_000) {
    console.log('Quote dies too soon to hand off through the page — NOT published. Re-run when the signer is standing by.');
    process.exit(3);
  }

  // Allowance-aware approval (same rules as the direct flow): if the
  // standing allowance already covers takerPays, no approval ships at all.
  const pTakerPays = BigInt(pQuote.takerPays);
  const pAllowance = await pub.readContract({
    address: USDT.address, abi: erc20Abi, functionName: 'allowance', args: [ACTIVITY_WALLET, pQuote.spender],
  });
  let pApprovalTx = null;
  if (pAllowance >= pTakerPays) {
    console.log(`Standing allowance ${formatUnits(pAllowance, USDT.decimals)} ${USDT.symbol} already covers takerPays — payload ships without an approval.`);
  } else {
    const ap = prepareApprovalTx(firmP, USDT.address); // validated against the quote
    pApprovalTx = { to: ap.to, data: ap.data, value: String(ap.value ?? '0') };
    if (pAllowance > 0n) console.log('Note: standing allowance is non-zero but insufficient — the page will zero it before this approval (Tether rule).');
  }
  const pSwap = prepareSwapTx(firmP, ATTRIBUTION_TAG); // target validated + tag appended
  const payload = {
    version: 1,
    rfqId: pRfqId,
    chainId: CHAIN_ID,
    taker: ACTIVITY_WALLET,
    amountStr,
    takerPays: pQuote.takerPays,
    buyAmount: pQuote.buyAmount,
    spender: pQuote.spender,
    expiresAt: pQuote.expiresAt,
    tag: ATTRIBUTION_TAG,
    approvalTx: pApprovalTx,
    swapTx: { to: pSwap.to, data: pSwap.data, value: String(pSwap.value ?? '0') },
    publishedAt: new Date().toISOString(),
  };
  const payloadPath = join(root, 'docs', 'swap-payload.json');
  writeFileSync(payloadPath, JSON.stringify(payload, null, 2) + '\n');
  record({
    type: 'swap_payload_prepared', rfqId: pRfqId,
    amountUsdt: Number(formatUnits(pTakerPays, USDT.decimals)),
    spender: pQuote.spender, approvalsPrinted: pApprovalTx ? 1 : 0, via: 'publish',
  });
  try {
    execFileSync('git', ['add', 'docs/swap-payload.json'], { cwd: root, stdio: 'inherit' });
    execFileSync('git', ['commit', '-m', `Publish swap payload for rfq ${pRfqId} (expires ${pQuote.expiresAt})`], { cwd: root, stdio: 'inherit' });
    execFileSync('git', ['push', 'origin', 'main'], { cwd: root, stdio: 'inherit' });
    console.log('Payload pushed. It is readable at:');
    console.log('  https://raw.githubusercontent.com/PandiChang/corridorpay-celo/main/docs/swap-payload.json');
  } catch (e) {
    console.log(`Payload written to ${payloadPath} but git publish failed (${e.message}).`);
    console.log('Publish manually: git add docs/swap-payload.json && git commit -m publish && git push');
  }
  console.log(`\nSigner steps (signing page, step 4 管线通道): 1) tap「载入管线报价」 2) check amounts 3) tap「确认兑换」and confirm in the wallet.`);
  console.log(`Quote expires at ${pQuote.expiresAt} (${Math.round(pMsLeft / 1000)}s from publish) — the swap must be broadcast before then.`);
  console.log(`After the signer broadcasts, run: node scripts/swap-textile.mjs --verify <txHash> --rfq ${pRfqId}`);
  process.exit(0);
}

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
if (BigInt(quote.takerPays) > sellAmount) {
  console.log(`Quote rejected: takerPays ${quote.takerPays} exceeds the requested sellAmount ${sellAmount}. Nothing was spent.`);
  process.exit(1);
}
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

// Firm quotes live ~60 s. With a human signing externally, payloads are
// only worth printing if a realistic signing window remains.
const msLeft = Date.parse(quote.expiresAt) - Date.now();
if (!Number.isFinite(msLeft) || msLeft < 120_000) {
  console.log(`Quote ${rfqId} leaves only ${Math.round(msLeft / 1000)}s of validity — too short for external signing. Re-run for a fresh quote (pre-approve first with --preapprove). Nothing was spent.`);
  process.exit(3);
}

// Allowance-aware approval sequence. USD₮ follows Tether semantics: a
// non-zero allowance cannot be changed directly — it must be reset to 0
// first. And if the standing allowance already covers takerPays (the
// normal case after --preapprove), no approval is printed at all.
const takerPays = BigInt(quote.takerPays);
const allowance = await pub.readContract({
  address: USDT.address, abi: erc20Abi, functionName: 'allowance', args: [ACTIVITY_WALLET, quote.spender],
});
const approvalSteps = [];
if (allowance >= takerPays) {
  console.log(`Standing allowance ${formatUnits(allowance, USDT.decimals)} ${USDT.symbol} already covers takerPays — no approval needed.`);
} else {
  const apiApproval = prepareApprovalTx(firm, USDT.address); // validated against the quote
  if (allowance > 0n) {
    approvalSteps.push({ label: 'APPROVE RESET (USD₮ requires zeroing a non-zero allowance first)', to: USDT.address, data: approveCalldata(quote.spender, 0n) });
  }
  approvalSteps.push({ label: 'APPROVE', to: apiApproval.to, data: apiApproval.data });
}

const swap = prepareSwapTx(firm, ATTRIBUTION_TAG);
console.log('\n=== Payloads for external signing (activity wallet) ===');
approvalSteps.forEach((s, i) => console.log(`${i + 1}) ${s.label}  to=${s.to}\n   data=${s.data}`));
console.log(`${approvalSteps.length + 1}) SWAP (tag ${ATTRIBUTION_TAG} appended)  to=${swap.to}\n   data=${swap.data}`);
console.log(`Quote expires at ${quote.expiresAt} (${Math.round(msLeft / 1000)}s left) — the swap must be broadcast before then, or re-run for a fresh quote.`);
record({
  type: 'swap_payload_prepared', rfqId,
  amountUsdt: Number(formatUnits(takerPays, USDT.decimals)),
  spender: quote.spender, approvalsPrinted: approvalSteps.length,
});
console.log(`After broadcasting the swap, run: node scripts/swap-textile.mjs --verify <txHash> --rfq ${rfqId}`);
