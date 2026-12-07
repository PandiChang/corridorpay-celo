import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOrder, DEFAULT_POLICY } from '../src/policy.mjs';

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
