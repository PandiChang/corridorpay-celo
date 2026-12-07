import {
  recoverTypedDataAddress, parseSignature, getAddress, isAddressEqual,
} from "viem";
import { config, attributionCodes } from "./config.js";
import { publicClient, taggedWalletClient, ERC20_ABI } from "./chain.js";

/**
 * x402 ("exact" scheme) on Celo mainnet, settled by the service itself.
 *
 * Flow: no payment header -> 402 + PAYMENT-REQUIRED (base64 JSON).
 * Retry with PAYMENT-SIGNATURE carrying an EIP-3009 transferWithAuthorization
 * signature over USDT -> we verify the typed-data signature and every field
 * against the chain, then submit transferWithAuthorization from the service
 * wallet (the same settlement the hosted Celo facilitator performs; here the
 * service pays the gas). The settlement transaction carries FairGate's
 * ERC-8021 attribution suffix like every other transaction we send.
 */

const types = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
};

function domain() {
  return {
    name: config.usdtDomainName,
    version: config.usdtDomainVersion,
    chainId: config.chainId,
    verifyingContract: getAddress(config.usdt),
  };
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));

export function paymentRequiredBody(resourceUrl, description) {
  return {
    x402Version: 2,
    error: "Payment required",
    resource: { url: resourceUrl, description, mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: config.network,
        amount: config.priceUsdtBaseUnits,
        asset: getAddress(config.usdt),
        payTo: serviceAddress(),
        maxTimeoutSeconds: 300,
        extra: { name: config.usdtDomainName, version: config.usdtDomainVersion },
      },
    ],
    extensions: { "builder-code": attributionCodes()[0] },
  };
}

let _service = null;
export function serviceAddress() {
  if (!_service) _service = taggedWalletClient(config.servicePrivateKey);
  return _service.account.address;
}

/** Verify a decoded payment payload. Returns { ok, error?, authorization?, from? } */
export async function verifyPayment(payload) {
  const p = payload?.payload ?? payload;
  const auth = p?.authorization;
  const signature = p?.signature;
  if (!auth || !signature) return { ok: false, error: "malformed payment payload" };

  const from = getAddress(auth.from);
  const to = getAddress(auth.to);
  const value = BigInt(auth.value);
  const validAfter = BigInt(auth.validAfter);
  const validBefore = BigInt(auth.validBefore);
  const nonce = auth.nonce;
  const now = BigInt(Math.floor(Date.now() / 1000));

  if (!isAddressEqual(to, serviceAddress())) return { ok: false, error: "payTo mismatch" };
  if (value < BigInt(config.priceUsdtBaseUnits)) return { ok: false, error: "amount below price" };
  if (now < validAfter) return { ok: false, error: "authorization not yet valid" };
  if (now > validBefore) return { ok: false, error: "authorization expired" };

  let recovered;
  try {
    recovered = await recoverTypedDataAddress({
      domain: domain(),
      types,
      primaryType: "TransferWithAuthorization",
      message: { from, to, value, validAfter, validBefore, nonce },
      signature,
    });
  } catch (e) {
    return { ok: false, error: `signature recovery failed: ${e.shortMessage || e.message}` };
  }
  if (!isAddressEqual(recovered, from)) return { ok: false, error: "signer is not the payer" };

  const [used, balance] = await Promise.all([
    publicClient.readContract({ address: getAddress(config.usdt), abi: ERC20_ABI, functionName: "authorizationState", args: [from, nonce] }),
    publicClient.readContract({ address: getAddress(config.usdt), abi: ERC20_ABI, functionName: "balanceOf", args: [from] }),
  ]);
  if (used) return { ok: false, error: "authorization nonce already used" };
  if (balance < value) return { ok: false, error: "insufficient USDT balance" };

  return { ok: true, from, authorization: { from, to, value, validAfter, validBefore, nonce }, signature };
}

/** Settle a verified payment on-chain. Returns the transaction hash. */
export async function settlePayment({ authorization, signature }) {
  const { client } = _service ?? taggedWalletClient(config.servicePrivateKey);
  _service = _service ?? { client, account: client.account };
  const { v, r, s } = parseSignature(signature);
  const hash = await client.writeContract({
    address: getAddress(config.usdt),
    abi: ERC20_ABI,
    functionName: "transferWithAuthorization",
    args: [
      authorization.from, authorization.to, authorization.value,
      authorization.validAfter, authorization.validBefore, authorization.nonce,
      Number(v), r, s,
    ],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`settlement reverted: ${hash}`);
  return hash;
}

/**
 * Express middleware: require a valid x402 payment for the route.
 * On success sets req.payment = { from, txHash } and continues.
 */
export function requirePayment(description) {
  return async (req, res, next) => {
    const header = req.headers["payment-signature"] || req.headers["x-payment"];
    const resourceUrl = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
    if (!header) {
      const body = paymentRequiredBody(resourceUrl, description);
      res.setHeader("PAYMENT-REQUIRED", b64(body));
      return res.status(402).json(body);
    }
    let payload;
    try { payload = unb64(header); } catch { return res.status(402).json({ error: "undecodable payment header" }); }

    const verdict = await verifyPayment(payload);
    if (!verdict.ok) return res.status(402).json({ error: `payment invalid: ${verdict.error}` });

    try {
      const txHash = await settlePayment(verdict);
      req.payment = { from: verdict.from, txHash };
      res.setHeader("PAYMENT-RESPONSE", b64({ success: true, transaction: txHash, network: config.network, payer: verdict.from }));
      return next();
    } catch (e) {
      return res.status(402).json({ error: `settlement failed: ${e.shortMessage || e.message}` });
    }
  };
}

/** Client helper: build a signed payment payload for one call. */
export async function buildPaymentPayload(account, payTo) {
  const now = Math.floor(Date.now() / 1000);
  const nonceBytes = new Uint8Array(32);
  crypto.getRandomValues(nonceBytes);
  const nonce = "0x" + [...nonceBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const authorization = {
    from: account.address,
    to: getAddress(payTo),
    value: config.priceUsdtBaseUnits,
    validAfter: "0",
    validBefore: String(now + 600),
    nonce,
  };
  const signature = await account.signTypedData({
    domain: domain(),
    types,
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from, to: authorization.to, value: BigInt(authorization.value),
      validAfter: 0n, validBefore: BigInt(authorization.validBefore), nonce,
    },
  });
  return b64({ x402Version: 2, payload: { authorization, signature } });
}
