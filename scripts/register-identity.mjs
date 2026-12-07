// ERC-8004 identity registration for CorridorPay.
//
// Builds the registration file (agent.json -> data: URI, a format the
// ERC-8004 spec and Celo docs allow), then prints the exact register()
// transaction payload for the activity wallet's owner to sign and broadcast
// from their own wallet app. This script never holds a key and never sends.
//
// Usage:
//   node scripts/register-identity.mjs            -> print payload + summary
//   node scripts/register-identity.mjs --verify <txHash>
//                                                 -> read the receipt, decode
//                                                    the agent id, log evidence

import { createPublicClient, http, encodeFunctionData, parseEventLogs } from 'viem';
import { celo } from 'viem/chains';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIVITY_WALLET, ATTRIBUTION_TAG, IDENTITY_REGISTRY, RPC_URL, CELOSCAN } from '../src/config.mjs';
import { appendSuffix } from '../src/attribution.mjs';
import { record } from '../src/ledger.mjs';

const IDENTITY_ABI = [
  {
    type: 'function', name: 'register', stateMutability: 'nonpayable',
    inputs: [{ name: 'agentURI', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }],
  },
  {
    type: 'event', name: 'Registered',
    inputs: [
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'agentURI', type: 'string', indexed: false },
      { name: 'owner', type: 'address', indexed: true },
    ],
  },
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const agentFile = JSON.parse(readFileSync(join(root, 'agent.json'), 'utf8'));
const agentURI = 'data:application/json;base64,' + Buffer.from(JSON.stringify(agentFile)).toString('base64');

const verifyIdx = process.argv.indexOf('--verify');
if (verifyIdx >= 0) {
  const txHash = process.argv[verifyIdx + 1];
  const pub = createPublicClient({ chain: celo, transport: http(RPC_URL) });
  const receipt = await pub.getTransactionReceipt({ hash: txHash });
  const logs = parseEventLogs({ abi: IDENTITY_ABI, logs: receipt.logs, eventName: 'Registered' });
  const agentId = logs[0]?.args?.agentId?.toString();
  console.log(`Registration tx ${txHash}: status ${receipt.status}, agentId ${agentId ?? '(not decoded)'}`);
  console.log(`Evidence: ${CELOSCAN}/tx/${txHash}`);
  record({ type: 'identity_registered', txHash, agentId, evidence: `${CELOSCAN}/tx/${txHash}` });
  process.exit(receipt.status === 'success' ? 0 : 1);
}

const data = appendSuffix(
  encodeFunctionData({ abi: IDENTITY_ABI, functionName: 'register', args: [agentURI] }),
  ATTRIBUTION_TAG,
);

console.log('=== ERC-8004 identity registration — payload for external signing ===');
console.log(`From (activity wallet): ${ACTIVITY_WALLET}`);
console.log(`To (Identity Registry): ${IDENTITY_REGISTRY}`);
console.log(`Value: 0 CELO (gas only, a few cents of CELO)`);
console.log(`Agent name: ${agentFile.name}`);
console.log(`agentURI: data:application/json;base64,… (${agentURI.length} chars, full file in agent.json)`);
console.log(`Calldata (with ERC-8021 attribution suffix ${ATTRIBUTION_TAG}):`);
console.log(data);
record({ type: 'payload_prepared', step: 'register_identity', to: IDENTITY_REGISTRY });
console.log('\nSign and broadcast this from the activity wallet, then run:');
console.log('  node scripts/register-identity.mjs --verify <txHash>');
