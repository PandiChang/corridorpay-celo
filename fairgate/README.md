# FairGate — One Account, One Quota

**Track 2 · Agent Vault: Online & Onchain Checkouts** — Agents Open for Business (Celo × Loops House)

A pay-per-call API gateway for the agent economy. **Buyer agents sign in to the operator console through Agent Vault — they fill the login form with mock tokens and never see the password — and that sign-in is what ties the agent's key to the operator's account.** The account carries the free quota, not the key. Past the quota, the agent pays **$0.01 USDT per call over x402** on **Celo mainnet**, settled to the service's vault wallet.

---

## The problem

Every API that serves agents gets farmed the same way: one operator spins up 500 fresh keys, drains the free tier 500 times, and resells the haul. Per-key quotas and API keys all count *keys* — and keys are free.

The obvious fix — "make the agent sign in as its operator" — is worse: it puts the operator's real password inside the agent's context, where any prompt injection can lift it. Sellers are stuck between counting keys (farmable) and holding passwords (leakable).

## The named user and the job

**Chen Wei**, an indie developer, sells a small Celo chain-data API that MiniPay companion agents call to decide when to move money (gas conditions, stablecoin supply). Bot keys burned his free tier in a weekend. He does not want to charge real customers from the first call, and he refuses to hand his console password to any agent. His rule:

> *"My agents sign in as me — without ever holding my password. My account gets 3 free calls a day no matter how many keys I run, and after that it's a cent a call, paid by the agent itself."*

FairGate is that rule, enforced by Agent Vault sign-in + on-chain payment instead of trust.

## How it works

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

- **Sign-in is the identity.** The operator stores the FairGate console login in their Agent Vault. The agent drives the vault's proxied browser over the hosted MCP server and fills the form with **mock tokens** (`av_login_…`); the proxy swaps in the real password at fill time, on the registered site only (URL locking). The agent process never holds a credential — a prompt injection finds nothing to steal. That is the track's sentence, implemented literally: *sign in on a regular website with Agent Vault, without seeing the password — and pay onchain with x402.*
- **Per account, not per key.** The console dashboard displays a pairing code derived from the account and the agent's address. The agent presents it once, with a signed request, and its ERC-8004 key is bound to the account. Every key the operator binds draws from the **same** free pool — the sybil move that breaks per-key tiers does nothing here (demo step 4 proves it with two keys).
- **x402 settlement into the service vault.** Paid calls use the x402 `exact` scheme: the agent signs an EIP-3009 `transferWithAuthorization` for USDT; FairGate verifies the typed-data signature and every field against the chain, then settles it on Celo mainnet to the service wallet (the registered PayTo) and answers with a `PAYMENT-RESPONSE` receipt. Settlement is performed by the service itself (the same on-chain mechanism the hosted Celo facilitator runs; with an `X402_API_KEY` the code path can be pointed at `api.x402.celo.org` instead).
- **Attribution.** Every transaction FairGate's wallets send carries an ERC-8021 attribution suffix holding two codes: **`celo_3ad97156523a`**, the code Loops House assigned at registration (the one the leaderboard credits), and our self-derived app code `celo_9c664e72cc2b` (`codeFromRepo("pandichang/fairgate")`). Per the event FAQ, x402 settlements are attributed via the registered PayTo address instead.

## On-chain anchors (Celo mainnet, chain 42220)

| Thing | Value |
|---|---|
| ERC-8004 Identity Registry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| USDT (payment asset) | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` |
| FairGate service wallet (x402 PayTo) | `0x56B27c2D31D29283bEB19030Cc9D52625cc48359` |
| Buyer agent wallet (demo key 1) | `0x2052556bb02D9f363e06EE8A4Eb8443E3f74d380` |
| Buyer agent wallet (demo key 2, same account) | `0x6b8e29814de946F3e3Af7F385691764646F9021C` |
| Buyer agent ERC-8004 ID | *(filled after registration — see `data/identity.json`)* |
| Attribution codes | **`celo_3ad97156523a`** (assigned by Loops House at registration, credited) + `celo_9c664e72cc2b` (self-derived app code) — both ride every transaction's suffix |

## Run it

```bash
npm install
node scripts/gen-wallets.js        # service + buyer agent wallets -> .keys/
node scripts/build-portal.js       # builds portal/console.html from the portal config
# host portal/console.html at a PUBLIC https URL (the vault proxy refuses
# loopback/private addresses), then set CONSOLE_URL to it in .env
node scripts/register-8004.js      # ERC-8004 registration (tagged, 2 txs)
npm start                          # FairGate API on :8402 (also serves /console)
node src/agent-client.js 6         # demo buyer: vault sign-in, pair, free quota, paid calls
npm test                           # offline unit tests (auth, pairing, quota, vault client, x402)
```

**Agent Vault setup (operator, once, in the dashboard at app.agentvault.io):**
1. Create a free account (no card needed for sign-in use).
2. Add a **login** for the console: the public console URL + the username/password from your portal config (`.keys/portal.config.json` in the live deployment).
3. Connect this agent and grant it that login: either complete the hosted-MCP OAuth sign-in once in a browser and choose the login under **Connected apps**, or create an **API key** (Vault → API keys → New key) scoped to the login and set it as `AGENTVAULT_ACCESS_TOKEN`.
4. Policy knobs (`.env`): `FREE_QUOTA` (default 3 per account per day), `PRICE_USDT` (default `10000` = $0.01).

## Demo script (what the judges can replay)

1. `curl /api/v1/brief` unsigned → **401** with instructions.
2. A signed request from an *unbound* key → **403 `agent_not_bound`** with the sign-in instructions.
3. The agent signs in to the console **through Agent Vault** (mock tokens in, password never in the agent), reads the pairing code, pairs → **bound to account `chenwei`**.
4. Two different agent keys of the same account call alternately → the **shared** free pool serves 3 free calls across both keys (remaining 2 → 1 → 0); the 4th call is a 402 no matter which key asks.
5. Next call → **402**; the agent pays $0.01 USDT via x402; settlement lands on Celo mainnet; retry → **200** with the settlement tx in `PAYMENT-RESPONSE`.

## Layout

- `src/server.js` — the gateway API (`/api/v1/brief`, `/api/v1/pair`, `/api/v1/whoami`, `/api/v1/policy`) + serves the console
- `src/gate.js` — admission policy: signature → account binding → account quota → x402
- `src/auth.js` — request signatures (EIP-191) with freshness window + replay guard
- `src/pairing.js` — console pairing codes and agent↔account bindings
- `src/vault.js` — Agent Vault hosted-MCP client (our own JSON-RPC client; no Agent Vault code runs locally)
- `src/x402.js` — x402 challenge / EIP-3009 verify / on-chain settlement
- `src/quota.js` — per-account daily quota ledger (persisted)
- `src/agent-client.js` — demo buyer agent (vault sign-in → pair → free → paid)
- `portal/` — the operator console website (template + build script; the built page is a demo merchant console)
- `scripts/` — wallet generation, ERC-8004 registration, portal build, status check
- `test/` — offline tests; `RECHECK.md` — the review record

## Notes for judges

- Code was written during the hackathon window (from 20 Nov 2026); this repo's history starts 7 Dec 2026.
- The console is a **demo merchant console**: the committed template ships with published throwaway values (`portal/portal.config.example.json`); the live deployment builds its page from a gitignored config with a fresh password, and that password exists only in the operator's Agent Vault and the built page's hash. A production deployment would keep the pairing derivation server-side.
- Gas for the agent's own transactions is paid in CELO, or in USDT through Celo's native fee abstraction when the CELO balance is empty (`scripts/register-8004.js`).
