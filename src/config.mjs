// CorridorPay configuration. Every operational parameter is a config item:
// nothing about wallets, amounts, corridors or recipients is hard-coded in
// the flow logic. Secrets: this repo never holds a private key. Signing is
// always external (the activity wallet owner signs in their own wallet app).

export const CHAIN_ID = 42220; // Celo mainnet
export const RPC_URL = process.env.RPC_URL ?? 'https://forno.celo.org';
export const CELOSCAN = 'https://celoscan.io';

// --- Wallets -------------------------------------------------------------
// Activity wallet: sends every counted transaction. Its owner signs each
// payload externally; this code only builds payloads and verifies receipts.
export const ACTIVITY_WALLET =
  process.env.ACTIVITY_WALLET ?? '0x111111cab58e134a2e3ecd8d3fb72488cf01fefa';
// Payout wallet: registered on loops.house as the prize recipient.
// READ-ONLY reference. It never signs, never connects, never sends.
export const PAYOUT_WALLET =
  process.env.PAYOUT_WALLET ?? '0x00f66cb410890171a05a3afdf2ad1e8888888888';

// --- Attribution ---------------------------------------------------------
// Loops House issued attribution tag for this entry (ERC-8021 builder code).
// Assigned at registration on 2026-12-07; it must be in the calldata suffix
// of every transaction we want counted, from the very first one.
export const ATTRIBUTION_TAG = process.env.ATTRIBUTION_TAG ?? 'celo_3ad97156523a';

// --- Contracts (Celo mainnet, from official sources) ---------------------
// ERC-8004 Identity Registry — docs.celo.org/build/agents/8004
export const IDENTITY_REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
// Textile FX settlement (UniswapX LimitOrderReactor deployed by Textile) —
// docs.textilecredit.com/protocol/address-book (Celo section)
export const TEXTILE_REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
// Textile RFQ API v2 — docs.textilecredit.com/guides/swap-from-a-script
export const TEXTILE_API = process.env.TEXTILE_API ?? 'https://api.textilecredit.com/v2';
export const TEXTILE_API_KEY = process.env.TEXTILE_API_KEY ?? '';

// --- Tokens (Celo mainnet) ------------------------------------------------
// Addresses: hackathon page (loops.house) + Textile address book.
// Decimals: Textile address book (cNGN 6, IDRX 2, wFIAT 18, USD₮ 6).
export const USDT = { symbol: 'USD₮', address: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', decimals: 6 };
export const CORRIDORS = {
  cNGN: { symbol: 'cNGN', address: '0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f', decimals: 6, country: 'Nigeria' },
  IDRX: { symbol: 'IDRX', address: '0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22', decimals: 2, country: 'Indonesia' },
  wARS: { symbol: 'wARS', address: '0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D', decimals: 18, country: 'Argentina' },
  wBRL: { symbol: 'wBRL', address: '0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0', decimals: 18, country: 'Brazil' },
  wMXN: { symbol: 'wMXN', address: '0x337E7456B420bD3481e7FA61fA9850343d610d34', decimals: 18, country: 'Mexico' },
  wCOP: { symbol: 'wCOP', address: '0x8a1D45e102e886510e891d2Ec656a708991e2D76', decimals: 18, country: 'Colombia' },
};
// Default corridor for the demo remittance: USD₮ -> wCOP (Colombia).
export const DEFAULT_CORRIDOR = process.env.CORRIDOR ?? 'wCOP';

// --- External recipient ----------------------------------------------------
// The payout leg must reach a recipient outside the team. We pay the Celo
// Community Fund — the Celo governance contract, publicly labelled on
// CeloScan as "Celo: Community Fund" and documented on the Celo forum as
// the community treasury. Evidence:
//   https://celoscan.io/address/0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972
//   https://forum.celo.org/t/celo-community-fund-and-proposal-allocations/2546
export const COMMUNITY_FUND = '0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972';
export const RECIPIENT_ADDRESS = process.env.RECIPIENT_ADDRESS ?? COMMUNITY_FUND;
export const RECIPIENT_LABEL = 'Celo Community Fund (Celo governance contract)';

// --- Amounts ---------------------------------------------------------------
// Faucet budget for this event: 0.25 CELO (gas) + 0.10 USD₮ (swap principal).
// NOTE: Textile's documented mainnet RFQ floor defaults to $1 of notional;
// see RECHECK.md for the live-quote check on this point before broadcasting.
export const SWAP_AMOUNT_USDT = process.env.SWAP_AMOUNT_USDT ?? '0.10';
