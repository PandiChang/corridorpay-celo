import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDataSuffix, appendSuffix, fromDataSuffix, parseSuffix } from '../src/attribution.mjs';

test('matches the SDK documentation example vector', () => {
  // From celo-org/attribution-tags docs: code "celo" encodes as
  // 0x63656c6f ("celo") + 04 (length) + 00 (schema 0) + marker.
  assert.equal(
    toDataSuffix('celo'),
    '0x63656c6f040080218021802180218021802180218021',
  );
});

test('round-trips the issued Loops House tag', () => {
  const suffix = toDataSuffix('celo_3ad97156523a');
  assert.equal(fromDataSuffix(suffix), 'celo_3ad97156523a');
  assert.equal(fromDataSuffix('0xdeadbeef' + suffix.slice(2)), 'celo_3ad97156523a');
});

test('appendSuffix never double-tags', () => {
  const data = '0xa9059cbb' + '00'.repeat(64);
  const once = appendSuffix(data, 'celo_3ad97156523a');
  const twice = appendSuffix(once, 'celo_3ad97156523a');
  assert.equal(once, twice);
  assert.equal(fromDataSuffix(twice), 'celo_3ad97156523a');
});

test('rejects malformed codes', () => {
  assert.throws(() => toDataSuffix(''));
  assert.throws(() => toDataSuffix('Has Uppercase'));
  assert.throws(() => toDataSuffix('x'.repeat(33)));
});

test('unrelated calldata has no suffix', () => {
  assert.equal(fromDataSuffix('0xa9059cbb' + '00'.repeat(64)), null);
});

test('appendSuffix merges into a foreign suffix instead of stacking', () => {
  const foreign = appendSuffix('0x1234abcd', 'otherapp');
  const merged = appendSuffix(foreign, 'celo_3ad97156523a');
  const parsed = parseSuffix(merged);
  assert.deepEqual(parsed.codes, ['otherapp', 'celo_3ad97156523a']);
  // Exactly one marker sequence (4 repetitions of 8021) in the result.
  assert.equal(merged.split('8021802180218021802180218021').length - 1, 1);
});
