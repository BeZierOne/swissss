import type { DesignSystem, GridSpec, Rect } from './schema';
import { resolveModularGrid, type ModularGridBlueprint } from './modular-grid';
import { MODULAR_GRID_BLUEPRINTS } from '../presets/modular-grids';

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

/** Сходимость геометрии: сумма модулей и зазоров равна contentBox. */
export function geometryConverges(geometry: GridGeometry, epsilon = 0.05): boolean {
  const { contentBox, columns, rows, spec } = geometry;
  if (!columns.length || !rows.length) return false;
  const sumW =
    columns.reduce((a, c) => a + c.w, 0) + spec.columnGap * Math.max(0, spec.columns - 1);
  const sumH = rows.reduce((a, r) => a + r.h, 0) + spec.rowGap * Math.max(0, spec.rows - 1);
  return Math.abs(sumW - contentBox.w) <= epsilon && Math.abs(sumH - contentBox.h) <= epsilon;
}

/**
 * Спеки-кандидаты из blueprint-библиотеки при заданном baseline.
 * Для обратной совместимости с прежним GRID_PRESET_SPECS.
 */
export function gridSpecsFromBlueprints(
  blueprints: ModularGridBlueprint[] = MODULAR_GRID_BLUEPRINTS,
  pageWidth: number,
  pageHeight: number,
  baseline: number,
): GridSpec[] {
  const specs: GridSpec[] = [];
  for (const bp of blueprints) {
    try {
      const resolved = resolveModularGrid({
        pageWidth,
        pageHeight,
        blueprint: bp,
        baseline,
      });
      specs.push(resolved.spec);
    } catch {
      // пропускаем неразрешимые при данном baseline
    }
  }
  return specs;
}

/** @deprecated Используйте MODULAR_GRID_BLUEPRINTS + resolveModularGrid. Оставлено для тестов. */
export const GRID_PRESET_SPECS: GridSpec[] = MODULAR_GRID_BLUEPRINTS.map((bp) => ({
  id: bp.id,
  columns: bp.columns,
  rows: bp.rows,
  columnGap: 12,
  rowGap: 12,
  columnWeights: bp.columnWeights,
}));
