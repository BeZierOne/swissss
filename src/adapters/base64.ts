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
