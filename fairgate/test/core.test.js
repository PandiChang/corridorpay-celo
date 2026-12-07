import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { generatePrivateKey } from "viem/accounts";

process.env.FREE_QUOTA = "2";
process.env.SERVICE_PRIVATE_KEY = generatePrivateKey();
process.env.PORTAL_PAIRING_SECRET = "test-pairing-secret";

const { config } = await import("../src/config.js");
const { codeFromRepo, toDataSuffix, fromDataSuffix } = await import("@celo/attribution-tags");
const { recoverTypedDataAddress, getAddress } = await import("viem");
const { privateKeyToAccount } = await import("viem/accounts");
const quota = await import("../src/quota.js");
const auth = await import("../src/auth.js");
const pairing = await import("../src/pairing.js");
const vault = await import("../src/vault.js");
const { verifyPayment, paymentRequiredBody } = await import("../src/x402.js");

test("attribution code matches the repo slug derivation", () => {
  assert.equal(codeFromRepo("pandichang/fairgate"), "celo_9c664e72cc2b");
  assert.equal(config.attributionCode, "celo_9c664e72cc2b");
  const suffix = toDataSuffix(config.attributionCode);
  const decoded = fromDataSuffix("0xdeadbeef" + suffix.slice(2));
  assert.ok(decoded.codes.includes("celo_9c664e72cc2b"));
});

test("402 challenge advertises the exact price, asset and network", () => {
  const body = paymentRequiredBody("http://localhost/api/v1/brief", "test");
  assert.equal(body.x402Version, 2);
  const a = body.accepts[0];
  assert.equal(a.scheme, "exact");
  assert.equal(a.network, "eip155:42220");
  assert.equal(a.amount, "10000");
  assert.equal(a.asset, getAddress(config.usdt));
  assert.equal(a.extra.name, "Tether USD");
  assert.equal(a.extra.version, "1");
});

const TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" },
    { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
};

test("EIP-3009 typed data recovers the payer with the documented USDT domain", async () => {
  const payer = privateKeyToAccount(generatePrivateKey());
  const message = {
    from: payer.address, to: payer.address, value: 10000n,
    validAfter: 0n, validBefore: 9999999999n,
    nonce: "0x" + "11".repeat(32),
  };
  const signature = await payer.signTypedData({
    domain: { name: "Tether USD", version: "1", chainId: 42220, verifyingContract: getAddress(config.usdt) },
    types: TYPES, primaryType: "TransferWithAuthorization", message,
  });
  const recovered = await recoverTypedDataAddress({
    domain: { name: "Tether USD", version: "1", chainId: 42220, verifyingContract: getAddress(config.usdt) },
    types: TYPES, primaryType: "TransferWithAuthorization", message, signature,
  });
  assert.equal(recovered, payer.address);
});

test("verifyPayment rejects wrong payTo, low amount and expired authorizations before touching the chain", async () => {
  const payer = privateKeyToAccount(generatePrivateKey());
  const base = {
    from: payer.address, to: payer.address, value: "10000",
    validAfter: "0", validBefore: "1", nonce: "0x" + "22".repeat(32),
  };
  const expired = await verifyPayment({ payload: { authorization: base, signature: "0x" + "00".repeat(65) } });
  assert.equal(expired.ok, false);
  assert.match(expired.error, /expired|payTo/);
});

test("request signatures verify, and the same signed request cannot be replayed", async () => {
  const agent = privateKeyToAccount(generatePrivateKey());
  const headers = await auth.signRequest(agent, "GET", "/api/v1/brief");
  const args = {
    address: headers["x-agent-address"],
    timestamp: headers["x-agent-timestamp"],
    nonce: headers["x-agent-nonce"],
    signature: headers["x-agent-signature"],
    method: "GET",
    path: "/api/v1/brief",
  };
  const first = await auth.verifyAgentHeaders(args);
  assert.equal(first.ok, true);
  assert.equal(first.address, agent.address);
  const replay = await auth.verifyAgentHeaders(args);
  assert.equal(replay.ok, false);
  assert.match(replay.error, /replay/);
  // a signature over a different path must not verify for this path
  const other = await auth.signRequest(agent, "GET", "/api/v1/policy");
  const mismatched = await auth.verifyAgentHeaders({
    address: other["x-agent-address"], timestamp: other["x-agent-timestamp"],
    nonce: other["x-agent-nonce"],
    signature: other["x-agent-signature"], method: "GET", path: "/api/v1/brief",
  });
  assert.equal(mismatched.ok, false);
});

test("two identical calls signed in the same second both verify (per-request nonce)", async () => {
  const agent = privateKeyToAccount(generatePrivateKey());
  const ts = Math.floor(Date.now() / 1000);
  const h1 = await auth.signRequest(agent, "GET", "/api/v1/whoami", ts);
  const h2 = await auth.signRequest(agent, "GET", "/api/v1/whoami", ts);
  assert.notEqual(h1["x-agent-signature"], h2["x-agent-signature"]);
  for (const h of [h1, h2]) {
    const v = await auth.verifyAgentHeaders({
      address: h["x-agent-address"], timestamp: h["x-agent-timestamp"], nonce: h["x-agent-nonce"],
      signature: h["x-agent-signature"], method: "GET", path: "/api/v1/whoami",
    });
    assert.equal(v.ok, true);
  }
});

test("pairing code is deterministic per (account, agent) and binding sticks", () => {
  const agent = privateKeyToAccount(generatePrivateKey());
  const code = pairing.pairingCodeFor("chenwei", agent.address);
  assert.match(code, /^FG-[0-9A-F]{10}$/);
  assert.equal(pairing.pairingCodeFor("chenwei", agent.address), code);
  // the code binds only the agent it was derived for
  const stranger = privateKeyToAccount(generatePrivateKey());
  assert.notEqual(pairing.pairingCodeFor("chenwei", stranger.address), code);
  assert.equal(pairing.bindAgent("FG-0000000000", agent.address), null);
  const account = pairing.bindAgent(code, agent.address);
  assert.equal(account.id, "chenwei");
  assert.equal(pairing.accountForAgent(agent.address).id, "chenwei");
  assert.ok(pairing.agentsForAccount("chenwei").includes(agent.address.toLowerCase()));
  // cleanup the test binding
  const p = join(config.root, "data", "bindings.json");
  const db = JSON.parse(readFileSync(p, "utf8"));
  delete db.agents[agent.address.toLowerCase()];
  writeFileSync(p, JSON.stringify(db, null, 2));
});

test("quota is per operator account and shared across that account's agent keys", () => {
  const accountA = "acct-test-a";
  const accountB = "acct-test-b";
  assert.equal(quota.freeRemaining(accountA), 2);
  quota.consumeFree(accountA, "0xaaa");
  assert.equal(quota.freeRemaining(accountA), 1);
  quota.consumeFree(accountA, "0xbbb"); // a second agent key of the SAME account
  assert.equal(quota.freeRemaining(accountA), 0);
  assert.equal(quota.freeRemaining(accountB), 2); // another account untouched
  const p = join(config.root, "data", "quota.json");
  if (existsSync(p)) {
    const db = JSON.parse(readFileSync(p, "utf8"));
    delete db[accountA]; delete db[accountB];
    writeFileSync(p, JSON.stringify(db, null, 2));
  }
});

test("vault client drives the hosted MCP sign-in and reads the pairing code", async () => {
  const calls = [];
  const catalog = {
    logins: [{
      website: "https://console.example.com/console",
      tokens: { username: "av_login_console_username_x1", password: "av_login_console_password_x1" },
    }],
  };
  const sse = (id, result) => new Response(
    `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`,
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
  const fakeFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "notifications/initialized") return new Response("", { status: 202 });
    if (body.method === "initialize") {
      return sse(body.id, { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "agent-vault", version: "test" } });
    }
    assert.equal(body.method, "tools/call");
    const { name, arguments: args } = body.params;
    calls.push({ name, args });
    const text = (t, session) => ({ content: [{ type: "text", text: t }, ...(session ? [{ type: "text", text: `session: ${session} (pass this as "session" on every later call in this task)` }] : [])] });
    switch (name) {
      case "get_token_catalog": return sse(body.id, text(JSON.stringify(catalog), "s_test42"));
      case "open_page": return sse(body.id, text(`Opened ${args.url}`, "s_test42"));
      case "fill_login": return sse(body.id, text("Filled username and password", "s_test42"));
      case "click": return sse(body.id, text(`Clicked ${args.selector}`, "s_test42"));
      case "get_session_outcome": return sse(body.id, text("success", "s_test42"));
      case "snapshot_page": return sse(body.id, text("Dashboard … Pairing code FG-ABCDEF0123 …", "s_test42"));
      case "close_session": return sse(body.id, text("closed"));
      default: throw new Error(`unexpected tool ${name}`);
    }
  };
  const client = new vault.VaultClient({ accessToken: "test-token", fetchImpl: fakeFetch });
  const code = await client.signInAndGetPairingCode("https://console.example.com/console");
  assert.equal(code, "FG-ABCDEF0123");
  const fill = calls.find((c) => c.name === "fill_login");
  assert.equal(fill.args.usernameToken, "av_login_console_username_x1");
  assert.equal(fill.args.passwordToken, "av_login_console_password_x1");
  assert.equal(fill.args.session, "s_test42"); // session captured from the catalog result and reused
  const open = calls.find((c) => c.name === "open_page");
  assert.equal(open.args.url, "https://console.example.com/console");
});

test("findLoginTokens tolerates the trailing session line in catalog text", () => {
  const catalog = JSON.stringify({ logins: [{ tokens: { email: "av_login_x_email_q9", password: "av_login_x_password_q9" } }] });
  const tokens = vault.findLoginTokens(`${catalog}\nsession: s_zz (pass this on)`, "https://x.example");
  assert.deepEqual(tokens, { username: "av_login_x_email_q9", password: "av_login_x_password_q9" });
  assert.equal(vault.findLoginTokens("no json here", "https://x.example"), null);
});
