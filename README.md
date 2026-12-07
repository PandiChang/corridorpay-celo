# CorridorPay — a corridor-policy remittance agent on Celo mainnet

**Built for:** Celo "Agents Open for Business" (Loops House), Track 1 · Stablecoin Corridors.
**Submission deadline:** 7 Dec 2026, 09:00 GMT. **Agent wallet:** `0x111111cab58e134a2e3ecd8d3fb72488cf01fefa`
**Attribution tag (ERC-8021):** `celo_3ad97156523a` — carried in the calldata suffix of the agent's swap and payout transactions (the plain ERC-20 approval is the one exception: per the Textile docs it carries no tag).

## The problem

A remittance desk that lets an AI agent move money across borders has a
compliance problem before it has a payments problem: which corridors may
the agent use, how much may it send, who may it pay, and at what rate? If
those answers live in a human's head, the agent cannot be trusted with a
live wallet. CorridorPay puts the answers in a **policy gate** that every
order must pass before a single token moves.

## How it works

```
remittance order
      │
      ▼
 corridor policy gate ─── deny ──► stopped, reason written to the ledger
      │ allow
      ▼
 Textile FX firm quote (USD₮ → local stablecoin, RFQ against live makers)
      │
      ▼
 policy gate re-checks the firm quote (slippage vs preview, expiry)
      │
      ▼
 tagged swap on Celo mainnet (LimitOrderReactor, attribution suffix)
      │
      ▼
 local currency paid out to the external recipient ──► receipt in ledger
```

- **Policy engine** (`src/policy.mjs`, pure and unit-tested): allowed
  corridors (the six listed Track 1 corridors), single-order and daily
  caps, a recipient allowlist, a firm-quote slippage cap, quote expiry —
  and a hard refusal to ever pay the desk's own wallets.
- **Conversion** (`src/textile.mjs`, `scripts/swap-textile.mjs`): Textile
  FX RFQ API v2, keyless flow. A firm quote is requested with a
  `TakerControl` EIP-712 proof; the returned `transactions.swap` is sent
  with our ERC-8021 tag appended, exactly as the Loops House guide
  prescribes. No AMM, no routing through Uniswap — settlement is Textile's
  own audited LimitOrderReactor deployment.
- **Identity** (`scripts/register-identity.mjs`, `agent.json`): the agent
  registers on the ERC-8004 Identity Registry
  (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`) with a `data:` URI
  registration file.
- **Audit ledger** (`src/ledger.mjs`): the remittance runner records its
  balance check, preview and policy verdict; the swap and payout scripts
  record prepared payloads, broadcast hashes and fill status — one JSON
  line per step in `ledger/ledger.jsonl`. The daily cap counts payloads
  as committed the moment they are prepared, so it cannot be dodged by
  skipping a `--verify` run.
- **No keys in the repo, ever.** The code builds transaction payloads and
  verifies receipts; the activity wallet's owner signs in their own
  wallet app. The payout wallet registered for prizes is a read-only
  reference in config and never signs anything.

## The demo remittance

Sell **0.10 USD₮ → wCOP** (Colombia corridor) and pay the wCOP out to the
**Celo Community Fund** — the Celo governance contract, an ecosystem
treasury unambiguously outside this team:

- CeloScan (labelled "Celo: Community Fund"):
  https://celoscan.io/address/0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972
- Celo forum (Community Fund = the Governance contract):
  https://forum.celo.org/t/celo-community-fund-and-proposal-allocations/2546

Live dry run on 2026-12-07 (read-only, nothing broadcast): the Textile
preview quoted `0.10 USD₮ → ≈354.46 wCOP`, and the policy gate returned
ALLOW. Note the dry run checks policy against the live *preview* rate —
no firm quote exists until the TakerControl proof is signed. Reproduce
with `npm run demo`.

One honest caveat, verified against the Textile docs: the RFQ firm-quote
minimum defaults to **$1 of notional** on mainnet, while the event faucet
issues **0.10 USD₮**. The preview accepts 0.10; whether a firm quote is
issued at that size is decided by makers at execution time. The swap
amount is a config item (`SWAP_AMOUNT_USDT`) precisely so it can be
raised the moment more USD₮ is available, and the swap script reports a
`no_quote` outcome without spending anything if makers decline the size.

## Track 1 requirements — where each one lives

| Requirement | Where |
|---|---|
| ≥1 tagged Textile FX conversion in a listed corridor, used in the product flow | `scripts/swap-textile.mjs` — the conversion *is* step 2 of the remittance flow, tag appended to `transactions.swap.data` |
| Local-stablecoin payment reaches a recipient outside the team | `scripts/pay-recipient.mjs` — wCOP to the Celo Community Fund (evidence above) |
| ERC-8004 identity | `scripts/register-identity.mjs` + `agent.json` |
| No arbitrage / self-trading / market making | The flow is one-directional (convert → pay out); the policy engine refuses self-payment outright |

## On-chain evidence

Filled in as the signing batch completes (all from activity wallet
`0x111111…fefa`, all tagged `celo_3ad97156523a`):

- ERC-8004 registration: _pending broadcast_
- USD₮ approval: _pending broadcast_
- Textile FX swap (USD₮ → wCOP): _pending broadcast_
- wCOP payout to the Community Fund: _pending broadcast_

## Run it

```bash
npm install
npm test          # policy engine + ERC-8021 suffix vectors
npm run demo      # live read-only dry run: balances, preview, policy
node scripts/register-identity.mjs   # prints the register() payload
node scripts/swap-textile.mjs        # preview, policy, TakerControl payload
node scripts/pay-recipient.mjs       # prints the payout payload
```

Each script prints the exact payload for external signing and supports
`--verify <txHash>` to read back the receipt and log the evidence.

## Signing checklist (for the wallet owner — OKX, activity wallet only)

0. **Claim the faucets** (FaucetDrops, wallet connected): CELO pool code
   `PM2M4C` → 0.25 CELO; USD₮ pool code `QXO4ND` → 0.10 USD₮.
1. **ERC-8004 register** — payload printed by `register-identity.mjs` (gas only).
2. **Pre-approve USD₮** — payload printed by `swap-textile.mjs --preapprove`
   (approves the Textile reactor up to the order amount). Do this BEFORE
   any quote exists: firm quotes live ~60 s, far too short to fit an
   approval inside the window.
3. **Sign the TakerControl proof** — off-chain EIP-712 message printed by
   `swap-textile.mjs`; moves nothing, approves nothing, ~60 s freshness.
4. **Textile swap** — re-run `swap-textile.mjs --proof …`: with the
   pre-approval in place it prints only the tagged swap payload. Broadcast
   it well before the quote's `expiresAt` (the script refuses to print
   payloads with under 120 s of validity left). If the quote names a
   different spender than the reactor, the run prints that spender's
   approval first — sign it and the swap back-to-back, or re-run.
5. **wCOP payout** — payload printed by `pay-recipient.mjs`.

Total funds moved: ≤ 0.10 USD₮ plus a few cents of CELO gas — all of it
from the event faucets.

## Lineage and disclosure

CorridorPay was written from scratch on 2026-12-07, inside the event
window (the event requires code written from 20 Nov 2026). It is a
ground-up rewrite by the same author as the ETHGlobal hackathon entry
"Payguard": the design idea — a policy gate in front of an agent's
outbound payments — is carried over, but no Payguard code was reused;
the chain (Celo, not Hedera), the executors (Textile FX + ERC-8004, not
HCS/SaucerSwap), the policy subject (remittance corridors, not DCA
orders) and every line of implementation are new. Built with AI
assistance (Muse); all code was written and reviewed in this repository
during the event window. This is a separate entry from any other team's
Payguard-derived work: it enters Track 1 only, and uses none of the
Agent Vault / Altana / x402 mechanisms.
