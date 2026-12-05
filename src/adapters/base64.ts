/** Кодирование байтов в base64 без Node Buffer (sandbox Figma). */
export function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triplet = (a << 16) | (b << 8) | c;
    const pad = bytes.length - i;
    result += alphabet[(triplet >> 18) & 63];
    result += alphabet[(triplet >> 12) & 63];
    result += pad > 1 ? alphabet[(triplet >> 6) & 63] : '=';
    result += pad > 2 ? alphabet[triplet & 63] : '=';
  }
  return result;
}

/** Декодирование base64 в байты (sandbox Figma). */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet.charCodeAt(i)] = i;

  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const output = new Uint8Array((cleaned.length * 3) / 4 - padding);
  let outIndex = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = lookup[cleaned.charCodeAt(i)]!;
    const c1 = lookup[cleaned.charCodeAt(i + 1)]!;
    const c2 = lookup[cleaned.charCodeAt(i + 2)]!;
    const c3 = lookup[cleaned.charCodeAt(i + 3)]!;
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIndex < output.length) output[outIndex++] = (triplet >> 16) & 255;
    if (outIndex < output.length) output[outIndex++] = (triplet >> 8) & 255;
    if (outIndex < output.length) output[outIndex++] = triplet & 255;
  }

  return output;
}
