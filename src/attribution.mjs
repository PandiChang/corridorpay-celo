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
  const codes = Array.isArray(code) ? code : [code];
  if (codes.length === 0) throw new Error('attribution code list must not be empty');
  for (const c of codes) {
    if (typeof c !== 'string' || c.length === 0) {
      throw new Error('attribution code must be a non-empty string');
    }
    if (!/^[a-z0-9_]+$/.test(c) || c.length > 32) {
      throw new Error(`invalid attribution code format: ${c}`);
    }
  }
  // Multi-code suffixes carry the codes comma-joined in one code field.
  const joined = codes.join(',');
  const codeHex = Buffer.from(joined, 'utf8').toString('hex');
  const lenHex = (joined.length).toString(16).padStart(2, '0');
  return `0x${codeHex}${lenHex}00${ERC8021_MARKER}`;
}

// Parse a Schema 0 suffix at the end of calldata. Returns
// { codes: string[], suffixHexLength } or null. Codes are comma-joined in
// the code field when more than one app shares the suffix.
export function parseSuffix(data) {
  if (typeof data !== 'string' || !data.startsWith('0x')) return null;
  const hex = data.slice(2).toLowerCase();
  if (!hex.endsWith(ERC8021_MARKER)) return null;
  const body = hex.slice(0, -ERC8021_MARKER.length);
  if (body.length < 4) return null;
  if (body.slice(-2) !== '00') return null;
  const len = parseInt(body.slice(-4, -2), 16);
  if (len === 0) return null;
  const codeHex = body.slice(-4 - len * 2, -4);
  if (codeHex.length !== len * 2) return null;
  const codes = Buffer.from(codeHex, 'hex').toString('utf8').split(',').filter(Boolean);
  if (codes.length === 0) return null;
  return { codes, suffixHexLength: len * 2 + 4 + ERC8021_MARKER.length };
}

// Append the suffix to existing calldata (hex string). If the calldata
// already ends with a Schema 0 suffix, the codes are MERGED into a single
// suffix — the official SDK behaviour — never stacked as two markers.
export function appendSuffix(data, code) {
  const existing = parseSuffix(data);
  if (!existing) return data + toDataSuffix(code).slice(2);
  if (existing.codes.includes(code)) return data;
  const base = data.slice(0, data.length - existing.suffixHexLength);
  return base + toDataSuffix([...existing.codes, code]).slice(2);
}

// Decode a Schema 0 suffix from the end of calldata. Returns the first
// code or null.
export function fromDataSuffix(data) {
  const parsed = parseSuffix(data);
  return parsed ? parsed.codes[0] : null;
}
