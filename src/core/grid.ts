import type { DesignSystem, GridSpec, Rect } from './schema';

export interface GridGeometry {
  spec: GridSpec;
  contentBox: Rect;
  columns: Rect[];
  rows: Rect[];
  cells: Rect[][];
}

function distribute(total: number, count: number, gap: number, weights?: number[]): number[] {
  if (count < 1) return [];
  const usable = total - gap * (count - 1);
  if (usable <= 0) {
    return Array.from({ length: count }, () => Math.max(0, total / count));
  }
  if (!weights || weights.length !== count) {
    const equal = usable / count;
    return Array.from({ length: count }, () => equal);
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (usable * w) / sum);
}

export function contentBoxForPage(
  design: DesignSystem,
  side: 'single' | 'left' | 'right' = 'single',
): Rect {
  const { width, height } = design.page;
  const { top, bottom, inner, outer } = design.margins;
  const left = side === 'left' ? outer : inner;
  const right = side === 'left' ? inner : outer;
  const singleLeft = side === 'single' ? outer : left;
  const singleRight = side === 'single' ? outer : right;
  return {
    x: singleLeft,
    y: top,
    w: width - singleLeft - singleRight,
    h: height - top - bottom,
  };
}

export function buildGridGeometry(
  design: DesignSystem,
  spec: GridSpec,
  side: 'single' | 'left' | 'right' = 'single',
): GridGeometry {
  const box = contentBoxForPage(design, side);
  const colWidths = distribute(box.w, spec.columns, spec.columnGap, spec.columnWeights);
  const rowHeights = distribute(box.h, spec.rows, spec.rowGap, spec.rowWeights);

  const columns: Rect[] = [];
  let x = box.x;
  for (let c = 0; c < spec.columns; c++) {
    columns.push({ x, y: box.y, w: colWidths[c], h: box.h });
    x += colWidths[c] + (c < spec.columns - 1 ? spec.columnGap : 0);
  }

  const rows: Rect[] = [];
  let y = box.y;
  for (let r = 0; r < spec.rows; r++) {
    rows.push({ x: box.x, y, w: box.w, h: rowHeights[r] });
    y += rowHeights[r] + (r < spec.rows - 1 ? spec.rowGap : 0);
  }

  const cells: Rect[][] = [];
  for (let r = 0; r < spec.rows; r++) {
    const row: Rect[] = [];
    for (let c = 0; c < spec.columns; c++) {
      row.push({
        x: columns[c].x,
        y: rows[r].y,
        w: columns[c].w,
        h: rows[r].h,
      });
    }
    cells.push(row);
  }

  return { spec, contentBox: box, columns, rows, cells };
}

/** Прямоугольник, охватывающий диапазон модулей [colStart, colEnd) × [rowStart, rowEnd). */
export function spanRect(
  geometry: GridGeometry,
  colStart: number,
  colEnd: number,
  rowStart: number,
  rowEnd: number,
): Rect {
  const { columns, rows, spec } = geometry;
  if (colStart < 0 || colEnd > spec.columns || colStart >= colEnd) {
    throw new Error('Некорректный диапазон колонок');
  }
  if (rowStart < 0 || rowEnd > spec.rows || rowStart >= rowEnd) {
    throw new Error('Некорректный диапазон рядов');
  }
  const firstCol = columns[colStart];
  const lastCol = columns[colEnd - 1];
  const firstRow = rows[rowStart];
  const lastRow = rows[rowEnd - 1];
  return {
    x: firstCol.x,
    y: firstRow.y,
    w: lastCol.x + lastCol.w - firstCol.x,
    h: lastRow.y + lastRow.h - firstRow.y,
  };
}

export function rectsOverlap(a: Rect, b: Rect, epsilon = 0.01): boolean {
  return !(
    a.x + a.w <= b.x + epsilon ||
    b.x + b.w <= a.x + epsilon ||
    a.y + a.h <= b.y + epsilon ||
    b.y + b.h <= a.y + epsilon
  );
}

export function containsRect(outer: Rect, inner: Rect, epsilon = 0.01): boolean {
  return (
    inner.x >= outer.x - epsilon &&
    inner.y >= outer.y - epsilon &&
    inner.x + inner.w <= outer.x + outer.w + epsilon &&
    inner.y + inner.h <= outer.y + outer.h + epsilon
  );
}

export function snapToBaseline(y: number, step: number, offset = 0): number {
  if (step <= 0) return y;
  return Math.round((y - offset) / step) * step + offset;
}

export const GRID_PRESET_SPECS: GridSpec[] = [
  { id: 'cols-1', columns: 1, rows: 1, columnGap: 0, rowGap: 0 },
  { id: 'cols-2', columns: 2, rows: 4, columnGap: 14, rowGap: 12 },
  { id: 'cols-3', columns: 3, rows: 4, columnGap: 12, rowGap: 12 },
  { id: 'cols-4', columns: 4, rows: 4, columnGap: 12, rowGap: 12 },
  { id: 'cols-6', columns: 6, rows: 4, columnGap: 10, rowGap: 12 },
  { id: 'grid-2x4', columns: 2, rows: 4, columnGap: 16, rowGap: 14 },
  { id: 'grid-3x4', columns: 3, rows: 4, columnGap: 12, rowGap: 12 },
  { id: 'grid-4x4', columns: 4, rows: 4, columnGap: 12, rowGap: 12 },
  { id: 'grid-4x5', columns: 4, rows: 5, columnGap: 12, rowGap: 10 },
  { id: 'grid-4x6', columns: 4, rows: 6, columnGap: 10, rowGap: 10 },
  { id: 'grid-4x8', columns: 4, rows: 8, columnGap: 10, rowGap: 8 },
  { id: 'grid-6x6', columns: 6, rows: 6, columnGap: 10, rowGap: 10 },
  { id: 'grid-6x8', columns: 6, rows: 8, columnGap: 8, rowGap: 8 },
  { id: 'grid-8x8', columns: 8, rows: 8, columnGap: 8, rowGap: 8 },
  {
    id: 'asym-2-1',
    columns: 3,
    rows: 4,
    columnGap: 14,
    rowGap: 12,
    columnWeights: [2, 1, 1],
  },
  {
    id: 'asym-1-2',
    columns: 3,
    rows: 4,
    columnGap: 14,
    rowGap: 12,
    columnWeights: [1, 1, 2],
  },
  {
    id: 'compound-6',
    columns: 6,
    rows: 5,
    columnGap: 10,
    rowGap: 10,
    columnWeights: [1, 1, 1, 1, 1, 1],
    rowWeights: [1.2, 1, 1, 1, 0.8],
  },
  {
    id: 'manuscript',
    columns: 1,
    rows: 6,
    columnGap: 0,
    rowGap: 12,
    rowWeights: [0.8, 1, 1, 1, 1, 0.6],
  },
];
