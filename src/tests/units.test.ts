import { describe, expect, it } from 'vitest';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt, ptToMm, roundPt } from '../core/units';

describe('units', () => {
  it('конвертирует mm ↔ pt', () => {
    expect(roundPt(mmToPt(25.4))).toBe(72);
    expect(roundPt(ptToMm(72), 1)).toBe(25.4);
  });

  it('даёт размеры A4 в pt', () => {
    expect(roundPt(A4_WIDTH_PT, 2)).toBe(595.28);
    expect(roundPt(A4_HEIGHT_PT, 2)).toBe(841.89);
  });
});
