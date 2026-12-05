import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from '../adapters/base64';

describe('bytesToBase64', () => {
  it('кодирует известную ASCII-строку', () => {
    const input = new TextEncoder().encode('Swiss');
    // "Swiss" → U3dpc3M=
    expect(bytesToBase64(input)).toBe('U3dpc3M=');
  });
});
