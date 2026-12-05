import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../adapters/base64';

describe('base64', () => {
  it('кодирует известную ASCII-строку', () => {
    const input = new TextEncoder().encode('Swiss');
    expect(bytesToBase64(input)).toBe('U3dpc3M=');
  });

  it('обратимо декодирует', () => {
    const source = new TextEncoder().encode('кириллица-test');
    const encoded = bytesToBase64(source);
    const decoded = base64ToBytes(encoded);
    expect(new TextDecoder().decode(decoded)).toBe('кириллица-test');
  });
});
