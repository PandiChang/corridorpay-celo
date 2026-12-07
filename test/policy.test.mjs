import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOrder, evaluatePayout, DEFAULT_POLICY } from '../src/policy.mjs';

const RECIPIENT = '0xD533Ca259b330c7A88f74E000a3FaEa2d63B7972'; // Celo Community Fund
const OWN = '0x111111cab58e134a2e3ecd8d3fb72488cf01fefa';
const policy = { ...DEFAULT_POLICY, recipientAllowlist: [RECIPIENT], ownWallets: [OWN] };
const goodOrder = { corridor: 'wCOP', amountUsdt: 0.1, recipient: RECIPIENT };
const goodQuote = { previewRate: 4000, firmRate: 3990, expiresAt: Date.now() + 60_000 };
const fresh = { spentTodayUsdt: 0 };

test('allows a compliant order', () => {
  const v = evaluateOrder(goodOrder, goodQuote, fresh, policy);
  assert.equal(v.decision, 'allow');
});

test('denies an unlisted corridor', () => {
  const v = evaluateOrder({ ...goodOrder, corridor: 'cEUR' }, goodQuote, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /not on the allowed list/);
});

test('denies amounts over the single-order cap', () => {
  const v = evaluateOrder({ ...goodOrder, amountUsdt: 26 }, goodQuote, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /single-order cap/);
});

test('denies when the daily cap would be exceeded', () => {
  const v = evaluateOrder({ ...goodOrder, amountUsdt: 20 }, goodQuote, { spentTodayUsdt: 90 }, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /daily cap/);
});

test('denies a recipient outside the allowlist', () => {
  const v = evaluateOrder({ ...goodOrder, recipient: '0x000000000000000000000000000000000000dEaD' }, goodQuote, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /allowlist/);
});

test('denies paying our own wallet even if allowlisted by mistake', () => {
  const badPolicy = { ...policy, recipientAllowlist: [RECIPIENT, OWN] };
  const v = evaluateOrder({ ...goodOrder, recipient: OWN }, goodQuote, fresh, badPolicy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /own wallets/);
});

test('denies a quote that slipped past the cap', () => {
  const v = evaluateOrder(goodOrder, { previewRate: 4000, firmRate: 3900, expiresAt: Date.now() + 60_000 }, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /slippage/);
});

test('denies an expired quote and a missing quote', () => {
  const expired = evaluateOrder(goodOrder, { previewRate: 4000, firmRate: 3999, expiresAt: Date.now() - 1 }, fresh, policy);
  assert.equal(expired.decision, 'deny');
  const none = evaluateOrder(goodOrder, null, fresh, policy);
  assert.equal(none.decision, 'deny');
});

test('denies a zero firm rate (fail closed)', () => {
  const v = evaluateOrder(goodOrder, { ...goodQuote, firmRate: 0 }, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /rate is zero/);
});

test('denies an unparseable quote expiry', () => {
  const v = evaluateOrder(goodOrder, { ...goodQuote, expiresAt: Number.NaN }, fresh, policy);
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /expiry/);
});

test('slippage a hair over the cap cannot round in', () => {
  const q = { previewRate: 10_000, firmRate: 10_000 - 50.4, expiresAt: Date.now() + 60_000 };
  const v = evaluateOrder(goodOrder, q, fresh, policy);
  assert.equal(v.decision, 'deny');
});

test('payout gate: allows a normal payout, caps the USD equivalent', () => {
  const ok = evaluatePayout(
    { corridor: 'wCOP', amountLocal: 300, usdtEquivalent: 0.09, recipient: RECIPIENT },
    fresh, policy,
  );
  assert.equal(ok.decision, 'allow');
  const over = evaluatePayout(
    { corridor: 'wCOP', amountLocal: 300, usdtEquivalent: 26, recipient: RECIPIENT },
    fresh, policy,
  );
  assert.equal(over.decision, 'deny');
});

test('payout gate: prize wallet is refused even if allowlisted', () => {
  const PRIZE = '0x00f66cb410890171a05a3afdf2ad1e8888888888';
  const badPolicy = { ...policy, recipientAllowlist: [PRIZE] };
  const v = evaluatePayout(
    { corridor: 'wCOP', amountLocal: 300, usdtEquivalent: 0.09, recipient: PRIZE },
    fresh, badPolicy,
  );
  assert.equal(v.decision, 'deny');
  assert.match(v.reasons.join(' '), /own wallets/);
});
