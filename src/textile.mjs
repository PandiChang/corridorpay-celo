// Textile FX RFQ API v2 client (keyless path), per the official docs:
//   - POST /rfq/preview  — free indicative price, no wallet, no signature.
//   - POST /rfq/request  — firm quote; keyless callers attach `takerProof`,
//     an EIP-712 "TakerControl" signature by the taker wallet. This client
//     never holds a key: it builds the exact typed-data payload for the
//     wallet owner to sign externally, and accepts the returned signature.
//   - POST /rfq/{id}/submit with the X-Rfq-Claim header after broadcasting.
// Docs: docs.textilecredit.com/api/v2/rfq and /guides/swap-from-a-script.

import { TEXTILE_API, TEXTILE_API_KEY, CHAIN_ID } from './config.mjs';
import { appendSuffix } from './attribution.mjs';

async function api(path, { method = 'GET', body, claim } = {}) {
  const res = await fetch(`${TEXTILE_API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(TEXTILE_API_KEY ? { Authorization: `Bearer ${TEXTILE_API_KEY}` } : {}),
      ...(claim ? { 'X-Rfq-Claim': claim } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    // A firm request blocks while makers answer; worst case ~70 s.
    signal: AbortSignal.timeout(75_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.error ?? {};
    throw Object.assign(new Error(e.message ?? `Textile API HTTP ${res.status}`), {
      status: res.status,
      code: e.code,
      reason: e.details?.reason,
      details: e.details,
    });
  }
  return json.data;
}

export function previewQuote({ sellToken, buyToken, sellAmount }) {
  return api('/rfq/preview', {
    method: 'POST',
    body: { chainId: CHAIN_ID, sellToken, buyToken, sellAmount: sellAmount.toString() },
  });
}

// The exact EIP-712 payload the taker wallet must sign for a keyless firm
// quote request (domain/types per the official swap-from-a-script guide).
export function buildTakerControlPayload(taker, nonceHex, issuedAtMs) {
  return {
    domain: { name: 'Textile Taker Control', version: '1', chainId: CHAIN_ID },
    types: {
      TakerControl: [
        { name: 'taker', type: 'address' },
        { name: 'chainId', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
        { name: 'issuedAt', type: 'uint256' },
      ],
    },
    primaryType: 'TakerControl',
    message: {
      taker,
      chainId: CHAIN_ID,
      nonce: nonceHex,
      issuedAt: issuedAtMs,
    },
  };
}

export async function requestFirmQuote({ sellToken, buyToken, sellAmount, taker, takerProof }) {
  const body = {
    chainId: CHAIN_ID,
    sellToken,
    buyToken,
    sellAmount: sellAmount.toString(),
    taker,
  };
  // Keyed callers skip the proof entirely (the key is the accountability).
  if (!TEXTILE_API_KEY) {
    if (!takerProof) throw new Error('keyless firm quote needs a takerProof signed by the taker wallet');
    body.takerProof = takerProof;
  }
  return api('/rfq/request', { method: 'POST', body });
}

export function submitFill(rfqId, claimToken, txHash) {
  return api(`/rfq/${rfqId}/submit`, { method: 'POST', body: { txHash }, claim: claimToken });
}

export function rfqStatus(rfqId, claimToken) {
  return api(`/rfq/${rfqId}`, { claim: claimToken });
}

// Prepare the swap transaction for external signing: take the API-returned
// transactions.swap and append OUR attribution tag (keyless path — the
// loops.house guide says: append your tag to transactions.swap.data before
// sending; never append a second suffix if one is already there).
export function prepareSwapTx(quoteResponse, attributionTag) {
  const swap = quoteResponse.transactions?.swap;
  if (!swap) throw new Error('quote response has no transactions.swap');
  return {
    to: swap.to,
    data: appendSuffix(swap.data, attributionTag),
    value: swap.value ?? '0',
    chainId: CHAIN_ID,
  };
}

export function prepareApprovalTx(quoteResponse) {
  const approval = quoteResponse.transactions?.approval;
  if (!approval) return null;
  // The approval is plain ERC-20 approve calldata; per Textile docs it
  // carries no attribution tag.
  return { to: approval.to, data: approval.data, value: approval.value ?? '0', chainId: CHAIN_ID };
}
