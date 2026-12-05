/** Канонические единицы движка — типографские пункты (1 pt = 1/72 дюйма). */

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

/** A4 в пунктах (ISO 216). */
export const A4_WIDTH_PT = 210 * (PT_PER_INCH / MM_PER_INCH);
export const A4_HEIGHT_PT = 297 * (PT_PER_INCH / MM_PER_INCH);

export function mmToPt(mm: number): number {
  return mm * (PT_PER_INCH / MM_PER_INCH);
}

export function ptToMm(pt: number): number {
  return pt * (MM_PER_INCH / PT_PER_INCH);
}

/**
 * Для MVP принимаем 1 единицу холста Figma = 1 pt.
 * Фактический размер PDF-экспорта нужно сверить вручную в Desktop.
 */
export function figmaUnitsToPt(units: number): number {
  return units;
}

export function ptToFigmaUnits(pt: number): number {
  return pt;
}

export function roundPt(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
