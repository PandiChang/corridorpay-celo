// ERC-8021 attribution suffix (Schema 0), implemented directly from the
// wire format documented in celo-org/attribution-tags (BUILDERS.md):
//
//   suffix = [code bytes][1 byte: code length][1 byte: schema id = 0x00]
//            [16 bytes: marker 0x80218021802180218021802180218021]
//
// The EVM ignores trailing calldata bytes, so appending the suffix never
// changes execution; indexers read it to attribute the transaction.
// Verified against the SDK documentation example:
//   code "celo" -> 0x63656c6f 04 00 80218021802180218021802180218021...

export const ERC8021_MARKER = '80218021802180218021802180218021'; // 16 bytes: "80218021" x4

export function toDataSuffix(code) {
  if (typeof code !== 'string' || code.length === 0) {
    throw new Error('attribution code must be a non-empty string');
  }
  if (!/^[a-z0-9_]+$/.test(code) || code.length > 32) {
    throw new Error(`invalid attribution code format: ${code}`);
  }
  const codeHex = Buffer.from(code, 'utf8').toString('hex');
  const lenHex = (code.length).toString(16).padStart(2, '0');
  return `0x${codeHex}${lenHex}00${ERC8021_MARKER}`;
}

// Append the suffix to existing calldata (hex string). Refuses to double-tag.
export function appendSuffix(data, code) {
  const suffix = toDataSuffix(code);
  if (data.toLowerCase().endsWith(suffix.slice(2).toLowerCase())) return data;
  return data + suffix.slice(2);
}

// Decode a Schema 0 suffix from the end of calldata. Returns code or null.
export function fromDataSuffix(data) {
  if (typeof data !== 'string' || !data.startsWith('0x')) return null;
  const hex = data.slice(2).toLowerCase();
  const marker = ERC8021_MARKER;
  if (!hex.endsWith(marker)) return null;
  const body = hex.slice(0, -marker.length);
  if (body.length < 4) return null;
  const schema = body.slice(-2);
  if (schema !== '00') return null;
  const len = parseInt(body.slice(-4, -2), 16);
  const codeHex = body.slice(-4 - len * 2, -4);
  if (codeHex.length !== len * 2) return null;
  return Buffer.from(codeHex, 'hex').toString('utf8');
}
