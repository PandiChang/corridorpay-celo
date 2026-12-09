# CorridorPay — a corridor-policy remittance agent on Celo mainnet, with the FairGate paid-gateway module

**Built for:** Celo "Agents Open for Business" (Loops House) — **one entry, two tracks:**
Track 1 · Stablecoin Corridors, and Track 2 · Agent Vault (Online & Onchain Checkouts).
**Submission deadline:** 7 Dec 2026, 09:00 GMT. **Agent wallet (main identity, `agent.json`):** `0x111111cab58e134a2e3ecd8d3fb72488cf01fefa`
**Attribution tag (ERC-8021):** `celo_3ad97156523a` — carried in the calldata suffix of the agent's counted transactions (the plain ERC-20 approval is the one exception: per the Textile docs it carries no tag).

## One product, two modules

CorridorPay is a remittance desk run by an agent. The desk's core problem is
moving money across borders under rules (Module A); the desk also *sells* the
data feed its decisions run on, and selling to other agents has its own trust
problem (Module B). Both modules are in this repository:

- **Module A — CorridorPay core** (`src/`, `scripts/`, Track 1): a policy gate
  in front of a live wallet — corridor allowlist, caps, recipient allowlist,
  slippage cap — then a Textile FX conversion and a local-currency payout to a
  recipient outside the team.
- **Module B — FairGate** (`fairgate/`, Track 2): the paid gateway the desk's
  chain-data API is sold through. Buyer agents sign in to the operator console
  **through Agent Vault** (mock tokens in, password never in the agent), the
  sign-in binds the agent's key to the operator's **account**, the account —
  not the key — carries a free daily quota, and past the quota the agent pays
  **$0.01 USDT per call over x402** on Celo mainnet.

The main ERC-8004 identity of this entry is the CorridorPay agent (activity
wallet above, `agent.json`). FairGate's wallets — a service wallet and two
buyer-agent wallets — appear in Module B's demo as the *buyer side* of the
gateway; their addresses and roles are listed in Module B's section below and
in `fairgate/README.md`.

---

## Module A — CorridorPay core (Track 1 · Stablecoin Corridors)

### The problem

A remittance desk that lets an AI agent move money across borders has a
compliance problem before it has a payments problem: which corridors may
the agent use, how much may it send, who may it pay, and at what rate? If
those answers live in a human's head, the agent cannot be trusted with a
live wallet. CorridorPay puts the answers in a **policy gate** that every
order must pass before a single token moves.

### How it works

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
- **Signing page (live app):** `docs/` in this repo, published at
  https://pandichang.github.io/corridorpay-celo/ — the wallet owner runs
  the whole Module A flow there (faucet claims, registration, pre-approval,
  TakerControl proof, swap, payout), one confirmation per step.

### The demo remittance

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
no firm quote exists until the TakerControl proof is signed. That
0.10 USD₮ run was the read-only dry-run preview only; the trade actually
executed was **1.00 USD₮ → 3529.67 wCOP** (see
[On-chain evidence](#on-chain-evidence), swap tx `0xb6d0c8e9…`).
Reproduce with `npm run demo`.

One honest caveat, verified against the Textile docs: the RFQ firm-quote
minimum defaults to **$1 of notional** on mainnet, while the event faucet
issues **0.10 USD₮** per claim. The faucet can be claimed repeatedly, so
the signing page targets a balance of ≥ 1.10 USD₮ before quoting; the
swap amount is a config item (`SWAP_AMOUNT_USDT`) and the swap script
reports a `no_quote` outcome without spending anything if makers decline
the size.

---

## Module B — FairGate (Track 2 · Agent Vault)

Full documentation: [`fairgate/README.md`](fairgate/README.md). Summary:

### The problem it solves

Every API that serves agents gets farmed the same way: one operator spins
up hundreds of fresh keys, drains the free tier hundreds of times, and
resells the haul — per-key quotas count *keys*, and keys are free. The
obvious fix, "make the agent sign in as its operator", puts the operator's
real password inside the agent's context, where any prompt injection can
lift it. FairGate is the third way: **sign-in is the identity, and the
account carries the quota.**

### How it works

```
operator ──stores console login──▶ Agent Vault
                                        │  mock tokens only
agent ──hosted MCP──▶ vault proxy browser ──signs in──▶ FairGate console
                                        │  dashboard shows a pairing code
agent ──code + signed request──▶ FairGate gate
              1. verify signature (the key behind the ERC-8004 identity)
              2. agent bound to an operator account?  no ──▶ 403
              3. quota ledger keyed by the ACCOUNT
                 free pool left? ── yes ──▶ serve free
                                  no ──▶ HTTP 402 (x402)
              4. agent pays $0.01 USDT (EIP-3009) ──▶ settle on-chain ──▶ serve
```

- **Agent Vault sign-in** (`fairgate/src/vault.js`): the agent drives the
  vault's proxied browser over the hosted MCP server and fills the console
  login form with mock tokens (`av_login_…`); the proxy swaps in the real
  password at fill time, on the registered site only. The agent process
  never holds a credential. Console (live demo site):
  https://pandichang.github.io/fairgate/
- **Per account, not per key** (`fairgate/src/pairing.js`,
  `fairgate/src/quota.js`): the console shows a pairing code derived from
  the account and the agent's address; presenting it once binds the
  agent's ERC-8004 key to the account. Every key the operator binds draws
  from the **same** free pool — the demo proves it with two keys
  alternating (3 free calls shared, the 4th is a 402 from either key).
- **x402 settlement** (`fairgate/src/x402.js`): paid calls use the x402
  `exact` scheme — EIP-3009 `transferWithAuthorization` for USDT, verified
  field-by-field against the chain, settled on Celo mainnet to the service
  wallet (the registered PayTo), answered with a `PAYMENT-RESPONSE`
  receipt.
- **Named user:** Chen Wei, an indie developer selling a small Celo
  chain-data API that MiniPay companion agents call — his rule ("my agents
  sign in as me, without ever holding my password; my account gets 3 free
  calls a day no matter how many keys I run") is the product spec, told in
  full in `fairgate/README.md`.

### FairGate on-chain anchors (Celo mainnet, chain 42220)

| Thing | Value |
|---|---|
| USDT (payment asset) | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` |
| FairGate service wallet (x402 PayTo) | `0x56B27c2D31D29283bEB19030Cc9D52625cc48359` |
| Buyer agent wallet (demo key 1) | `0x2052556bb02D9f363e06EE8A4Eb8443E3f74d380` |
| Buyer agent wallet (demo key 2, same account) | `0x6b8e29814de946F3e3Af7F385691764646F9021C` |
| Attribution codes on FairGate transactions | `celo_3ad97156523a` (Loops-assigned, credited) + `celo_9c664e72cc2b` (the module's self-derived app code) |

The buyer-agent wallets above are **demo participants** in Module B's
flow (the buyers knocking on the gateway). This entry's main agent
identity — the wallet in `agent.json` and in the submission's AGENT
WALLET field — is the CorridorPay activity wallet.

---

## Track requirements — where each one lives

**Track 1 · Stablecoin Corridors**

| Requirement | Where |
|---|---|
| ≥1 tagged Textile FX conversion in a listed corridor, used in the product flow | `scripts/swap-textile.mjs` — the conversion *is* step 2 of the remittance flow, tag appended to `transactions.swap.data` |
| Local-stablecoin payment reaches a recipient outside the team | `scripts/pay-recipient.mjs` — wCOP to the Celo Community Fund (evidence above) |
| ERC-8004 identity | `scripts/register-identity.mjs` + `agent.json` |
| No arbitrage / self-trading / market making | The flow is one-directional (convert → pay out); the policy engine refuses self-payment outright |

**Track 2 · Agent Vault (Online & Onchain Checkouts)**

| Requirement | Where |
|---|---|
| Agent signs in to a regular website through Agent Vault, without seeing the card or password | `fairgate/src/vault.js` + the live console at https://pandichang.github.io/fairgate/ — the agent fills the form with mock tokens only; the vault proxy injects the real password |
| Checkout / payment happens onchain with x402 | `fairgate/src/x402.js` — $0.01 USDT per call past the free quota, settled on Celo mainnet to the service wallet (PayTo `0x56B27c…8359`) |
| ERC-8004 identity | `fairgate/scripts/register-8004.js` — the buyer agent registers its own ERC-8004 identity (tagged) |
| Public X post about the project | Posted from the founder account; link recorded in the submission form's PUBLIC X POST field |

## On-chain evidence

All of the transactions below are complete on Celo mainnet (live run,
2026-12-07). Module A ran from the activity wallet
`0x111111cab58e134a2e3ecd8d3fb72488cf01fefa`; its transactions carry the
attribution tag `celo_3ad97156523a`, except the plain ERC-20 approval,
which per the Textile docs carries no tag.

Module A — remittance corridor:

- ERC-8004 registration (agent ID 10315): tx
  `0x4386c7e7594be82c0eb968005687f32d88259d82c3f856bf56694567fa05d456`
  (https://celoscan.io/tx/0x4386c7e7594be82c0eb968005687f32d88259d82c3f856bf56694567fa05d456)
- USD₮ pre-approval to the Textile LimitOrderReactor: tx
  `0xb3ab7d4808b5ca758be82fb702166b69574a0250022d513509f737467a9ffccf`
  (https://celoscan.io/tx/0xb3ab7d4808b5ca758be82fb702166b69574a0250022d513509f737467a9ffccf)
- Textile FX swap, 1.00 USD₮ → 3529.67 wCOP (firm quote
  `rfq_nilgQjThTwQi3d_K`; fill status confirmed "filled" via Textile): tx
  `0xb6d0c8e9ad9fb2d94a6eba8149c7c8be872f427f209604ba63d728a7bd9917af`
  (https://celoscan.io/tx/0xb6d0c8e9ad9fb2d94a6eba8149c7c8be872f427f209604ba63d728a7bd9917af)
- wCOP payout to the Celo Community Fund
  (`0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972`): tx
  `0x5242e808ba61b62ace231b1a2fa5f55881afd94577b96d1addafa10ca772b2f4`
  (https://celoscan.io/tx/0x5242e808ba61b62ace231b1a2fa5f55881afd94577b96d1addafa10ca772b2f4)

Module B — FairGate (wallets are pipeline-held demo wallets; funded by
three small transfers from the activity wallet — 0.03 USDT + 0.02 CELO to
the buyer agent, 0.03 CELO to the service wallet):

- Buyer agent ERC-8004 registration (agent ID 10320): tx
  `0xe39868e1ad3c995dcc3c55d5e0e685b7ea152c6095ab6290272f750d1a9aac94`
  (https://celoscan.io/tx/0xe39868e1ad3c995dcc3c55d5e0e685b7ea152c6095ab6290272f750d1a9aac94)
- Pairing → shared free quota: the buyer agent bound its key to the
  operator account with the console pairing code. The binding was
  completed through the gateway's built-in operator channel — the Agent
  Vault hosted MCP's device-approval page redirected to the account
  dashboard throughout this run, so the approval could not be completed
  there; the vault MCP client (`fairgate/src/vault.js`) implements the
  same binding over the vault transport. The account's shared free pool
  was then consumed live: two keys of the same account alternating
  calls, 3 → 2 → 1 → 0.
- x402 paid calls past the quota ($0.01 USDT each, EIP-3009, settled to
  the service wallet / registered PayTo
  `0x56B27c2D31D29283bEB19030Cc9D52625cc48359`, each answered with a
  PAYMENT-RESPONSE settlement receipt):
  - tx `0x530fc70473d738405640aead9a151e4ae35e47159395043de01ef8f0a624908d`
    (https://celoscan.io/tx/0x530fc70473d738405640aead9a151e4ae35e47159395043de01ef8f0a624908d)
  - tx `0x1774072436c0f20d715dacef5c3795f10d731fa88f2eb1309f211252a9982a3b`
    (https://celoscan.io/tx/0x1774072436c0f20d715dacef5c3795f10d731fa88f2eb1309f211252a9982a3b)
  - tx `0xcd72c3115c46dc257b7869f48b04d4ff57ccba72768dd3bb7ebaa16c9f77bff3`
    (https://celoscan.io/tx/0xcd72c3115c46dc257b7869f48b04d4ff57ccba72768dd3bb7ebaa16c9f77bff3)
    — a third settlement between the same two wallets, executed later
    the same day while filming the demo video.

## Repository layout

```
agent.json                 main agent registration file (CorridorPay, activity wallet)
src/ scripts/ test/        Module A — policy engine, Textile FX client, signing scripts
docs/                      Module A signing page (GitHub Pages live app)
ledger/                    Module A public audit ledger (JSONL)
fairgate/                  Module B — gateway server, vault client, console, tests
  src/                     gate, auth, pairing, quota, vault (MCP client), x402
  portal/                  operator console (template + example config; built page is gitignored)
  scripts/                 wallet generation, ERC-8004 registration, portal build
  test/                    offline unit tests (10)
  README.md                Module B full documentation
RECHECK.md                 review record for this entry (all rounds)
```

## Run it

Module A:

```bash
npm install
npm test          # policy engine + ERC-8021 suffix vectors (19 tests)
npm run demo      # live read-only dry run: balances, preview, policy
node scripts/register-identity.mjs   # prints the register() payload
node scripts/swap-textile.mjs        # preview, policy, TakerControl payload
node scripts/pay-recipient.mjs       # prints the payout payload
```

Each Module A script prints the exact payload for external signing and
supports `--verify <txHash>` to read back the receipt and log the evidence.

Module B (from `fairgate/`):

```bash
cd fairgate
npm install
npm test                        # offline unit tests (10)
node scripts/gen-wallets.js     # service + buyer agent wallets -> .keys/ (gitignored)
node scripts/build-portal.js    # builds portal/console.html from the portal config
node scripts/register-8004.js   # buyer agent ERC-8004 registration (tagged)
npm start                       # gateway API on :8402 (also serves /console)
node src/agent-client.js 6      # demo buyer: vault sign-in, pair, free quota, paid calls
```

## Signing checklist (for the wallet owner — OKX, activity wallet only)

0. **Claim the faucets** (FaucetDrops, wallet connected): CELO pool code
   `PM2M4C` → 0.25 CELO; USD₮ pool code `QXO4ND` → 0.10 USD₮ per claim,
   **repeat the USD₮ claim until the balance is ≥ 1.10** (the firm-quote
   minimum is $1). The signing page's step 0 links both pools and reads
   the balances back.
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
6. **Fund Module B** — three small transfers from the activity wallet:
   0.03 USDT and 0.02 CELO to the buyer agent
   `0x2052556bb02D9f363e06EE8A4Eb8443E3f74d380`, and 0.03 CELO to the
   service wallet `0x56B27c2D31D29283bEB19030Cc9D52625cc48359`. The
   FairGate live demo (registration, vault sign-in, quota, x402
   settlement) runs on those funds; its wallets are pipeline-held and
   need no further signing from the owner.

All funds come from the event faucets; the payout wallet registered for
prizes never signs anything.

## Lineage and disclosure

Both modules were written from scratch on 2026-12-07, inside the event
window (the event requires code written from 20 Nov 2026), and merged
into this single repository the same day because Loops House gives each
account one project slot — the entry therefore competes as one product in
Track 1 and Track 2, the two modules sharing the entry's identity and
attribution tag.

Module A's design idea — a policy gate in front of an agent's outbound
payments — is carried over from the same author's ETHGlobal hackathon
entry "Payguard", but no Payguard code was reused: the chain (Celo, not
Hedera), the executors (Textile FX + ERC-8004, not HCS/SaucerSwap), the
policy subject (remittance corridors, not DCA orders) and every line of
implementation are new. Module B is a separate, seller-side design (an
API *seller's* gateway: account-keyed quota enforced by Agent Vault
sign-in), not a payment-approval guard. Built with AI assistance
(Muse); all code was written and reviewed in this repository during
the event window.

**How this entry differs from the other Payguard-derived entry in this
event** (a teammate's, Tracks 2+4): that entry is a *buyer-side* payment
approval guard — a policy gate deciding whether its own agent may pay,
with an Altana variant. This entry is (A) a *remittance* product whose
policy subject is cross-border corridors and whose execution is a real
Textile FX conversion plus an external payout, and (B) a *seller-side*
gateway whose subject is the API seller's quota and whose mechanism is
Agent Vault sign-in + x402 settlement. Different side of the market,
different mechanism, different code — the shared ancestor is only the
abstract idea that an agent's money movement should pass a check first.

