/**
 * Модульная сетка по Йозефу Мюллеру-Бокману.
 *
 * Математика построения (высота модуля = целые строки, межряд = Leerzeilen,
 * каноны полей mb / golden, подгонка N = k·m+(k−1)·g) — через библиотеку
 * geviert (MIT © Melissa Wiederrecht), см. README «Атрибуция».
 *
 * Единицы здесь — англо-американские pt (1 pt = 1/72″), как в остальном движке.
 * geviert принимает любые согласованные «пункты»; именованную paper('A4')
 * не используем (там Didot). Дополнительно — канон Ван де Графа / Виллара
 * (общеизвестные формулы; см. также gridmath, MIT).
 */

import {
  grid as geviertGrid,
  marginsForAreaFraction,
  marginsFromRatio,
  typeArea as geviertTypeArea,
  type Margins as GeviertMargins,
} from 'geviert';
import type { DesignSystem, GridSpec, Rect } from './schema';
import { roundPt } from './units';

/** Каноны MB (geviert runtime: `mb`; в .d.ts назван `classical`). */
const MB_RATIO = { inner: 1, head: 1.5, outer: 2, tail: 3 };
const GOLDEN_RATIO = { inner: 3, head: 5, outer: 5, tail: 8 };

export type MarginCanonId =
  | 'mb'
  | 'golden'
  | 'van-de-graaf'
  | 'villard'
  | 'equal-baseline'
  | 'narrow';

export type GridUseCase = 'text' | 'album' | 'poster' | 'magazine';

export interface ModularGridBlueprint {
  id: string;
  /** Русское название для UI. */
  nameRu: string;
  /** Кратко: для чего подходит. */
  descriptionRu: string;
  formats: Array<'a4-portrait' | 'a5-portrait' | 'square'>;
  uses: GridUseCase[];
  columns: number;
  rows: number;
  /** Межколонник в долях базовой линии (обычно 1). */
  columnGapLines: number;
  /** Межряд (Leerzeilen) в долях базовой линии. */
  rowGapLines: number;
  marginCanon: MarginCanonId;
  /**
   * Доля площади страницы под наборное поле (для mb/golden через geviert).
   * Типично 0.55–0.72. Игнорируется для van-de-graaf / villard.
   */
  typeAreaFraction?: number;
  /** Явный масштаб единицы канона mb/golden (pt); если задан — важнее fraction. */
  marginScale?: number;
  columnWeights?: number[];
  /** Предпочтительный дефолт для формата. */
  defaultFor?: Array<'a4-portrait' | 'a5-portrait' | 'square'>;
}

export interface ResolvedModularGrid {
  spec: GridSpec;
  margins: DesignSystem['margins'];
  baseline: DesignSystem['baseline'];
  contentBox: Rect;
  moduleWidth: number;
  moduleHeight: number;
  linesPerModule: number;
  totalContentLines: number;
  columnGap: number;
  rowGap: number;
  /** Предупреждения ремесла (равные поля и т.п.). */
  advisories: string[];
}

/** Канон Ван де Графа: поля 1/9 и 2/9, наборное поле ⅔×⅔. */
export function vanDeGraafMargins(pageW: number, pageH: number): GeviertMargins {
  return {
    inner: pageW / 9,
    head: pageH / 9,
    outer: (2 * pageW) / 9,
    tail: (2 * pageH) / 9,
  };
}

/** Виллар де Оннекур (N=9): inner:head:outer:tail ≈ 1 : 1.5 : 2 : 3 от W/9 и H/9. */
export function villardMargins(pageW: number, pageH: number, n = 9): GeviertMargins {
  const ux = pageW / n;
  const uy = pageH / n;
  return {
    inner: ux,
    head: 1.5 * uy,
    outer: 2 * ux,
    tail: 3 * uy,
  };
}

function equalBaselineMargins(pageW: number, pageH: number, baseline: number): GeviertMargins {
  const u = Math.max(baseline, Math.round(Math.min(pageW, pageH) / 24 / baseline) * baseline);
  return { inner: u, head: u, outer: u, tail: u * 1.5 };
}

function narrowMargins(pageW: number, pageH: number, baseline: number): GeviertMargins {
  const u = Math.max(baseline, Math.round(Math.min(pageW, pageH) / 32 / baseline) * baseline);
  return { inner: u, head: u, outer: u * 1.25, tail: u * 1.75 };
}

export function resolveMarginCanon(
  pageW: number,
  pageH: number,
  canon: MarginCanonId,
  baseline: number,
  opts?: { typeAreaFraction?: number; marginScale?: number },
): GeviertMargins {
  switch (canon) {
    case 'van-de-graaf':
      return vanDeGraafMargins(pageW, pageH);
    case 'villard':
      return villardMargins(pageW, pageH);
    case 'equal-baseline':
      return equalBaselineMargins(pageW, pageH, baseline);
    case 'narrow':
      return narrowMargins(pageW, pageH, baseline);
    case 'mb':
    case 'golden': {
      const ratio = canon === 'mb' ? MB_RATIO : GOLDEN_RATIO;
      if (opts?.marginScale != null && opts.marginScale > 0) {
        return marginsFromRatio(ratio, opts.marginScale);
      }
      const fraction = opts?.typeAreaFraction ?? 0.62;
      return marginsForAreaFraction({ w: pageW, h: pageH }, ratio, fraction);
    }
    default: {
      const _exhaustive: never = canon;
      return _exhaustive;
    }
  }
}

function snapGutterToBaseline(lines: number, baseline: number): number {
  return Math.max(0, Math.round(lines)) * baseline;
}

/**
 * Строит модульную сетку: высота модуля и межряд кратны базовой линии;
 * межколонник — целое число строк; поля — из канона; наборное поле подогнано
 * к N = rows·m + (rows−1)·g (формула Бокмана / geviert).
 */
export function resolveModularGrid(input: {
  pageWidth: number;
  pageHeight: number;
  blueprint: ModularGridBlueprint;
  baseline: number;
  baselineOffset?: number;
  side?: 'single' | 'left' | 'right';
}): ResolvedModularGrid {
  const { blueprint } = input;
  const baseline = input.baseline > 0 ? input.baseline : 12;
  const side = input.side === 'left' ? 'left' : 'right';

  const rawMargins = resolveMarginCanon(
    input.pageWidth,
    input.pageHeight,
    blueprint.marginCanon,
    baseline,
    {
      typeAreaFraction: blueprint.typeAreaFraction,
      marginScale: blueprint.marginScale,
    },
  );

  const columnGap = snapGutterToBaseline(blueprint.columnGapLines, baseline);
  const rowGapLines = Math.max(0, Math.round(blueprint.rowGapLines));

  let geometry;
  try {
    geometry = geviertGrid({
      page: { w: input.pageWidth, h: input.pageHeight },
      margins: rawMargins,
      columns: blueprint.columns,
      columnGutter: columnGap,
      line: baseline,
      rows: blueprint.rows,
      rowGutterLines: rowGapLines,
      side,
    });
  } catch {
    // Fallback: ослабляем поля, если наборное поле слишком мелкое для рядов.
    const loose = {
      ...rawMargins,
      head: Math.max(baseline, rawMargins.head * 0.75),
      tail: Math.max(baseline * 2, rawMargins.tail * 0.75),
      inner: Math.max(baseline, rawMargins.inner * 0.75),
      outer: Math.max(baseline, rawMargins.outer * 0.75),
    };
    geometry = geviertGrid({
      page: { w: input.pageWidth, h: input.pageHeight },
      margins: loose,
      columns: Math.max(1, blueprint.columns),
      columnGutter: columnGap,
      line: baseline,
      rows: Math.max(2, Math.min(blueprint.rows, 8)),
      rowGutterLines: rowGapLines,
      side,
    });
  }

  const ta = geometry.typeArea;
  const moduleWidth = geometry.columns[0]?.w ?? 0;
  const moduleHeight = geometry.rows[0]?.h ?? 0;
  const rowGap = geometry.rowGutter;
  const linesPerModule = geometry.linesPerField ?? Math.round(moduleHeight / baseline);

  // Поля из фактического type area (после подгонки глубины geviert ужимает хвост).
  const left = ta.x;
  const right = input.pageWidth - ta.x - ta.w;
  const top = ta.y;
  const bottom = input.pageHeight - ta.y - ta.h;

  const margins: DesignSystem['margins'] =
    input.side === 'left'
      ? { top, bottom, inner: right, outer: left }
      : { top, bottom, inner: left, outer: right };

  // Для single: inner/outer уже как у right (spine слева в UI-одиночке = outer/inner из настроек книги).
  if (input.side === 'single' || input.side == null) {
    margins.inner = left;
    margins.outer = right;
  }

  const advisories: string[] = [];
  if (Math.abs(margins.top - margins.bottom) < 0.5 && Math.abs(margins.inner - margins.outer) < 0.5) {
    advisories.push('Поля почти равны со всех сторон — по Бокману это выглядит нерешительно.');
  }
  if (margins.bottom + 0.01 < margins.top) {
    advisories.push('Нижнее поле меньше верхнего — наборное поле должно «парить» выше.');
  }

  const spec: GridSpec = {
    id: blueprint.id,
    columns: blueprint.columns,
    rows: blueprint.rows,
    columnGap: roundPt(columnGap),
    rowGap: roundPt(rowGap),
    columnWeights: blueprint.columnWeights,
  };

  return {
    spec,
    margins: {
      top: roundPt(margins.top),
      bottom: roundPt(margins.bottom),
      inner: roundPt(margins.inner),
      outer: roundPt(margins.outer),
    },
    baseline: { step: baseline, offset: input.baselineOffset ?? 0 },
    contentBox: {
      x: roundPt(ta.x),
      y: roundPt(ta.y),
      w: roundPt(ta.w),
      h: roundPt(ta.h),
    },
    moduleWidth: roundPt(moduleWidth),
    moduleHeight: roundPt(moduleHeight),
    linesPerModule,
    totalContentLines:
      (geometry as { totalLines?: number }).totalLines ?? Math.round(ta.h / baseline),
    columnGap: roundPt(columnGap),
    rowGap: roundPt(rowGap),
    advisories,
  };
}

/** Проверка сходимости: сумма модулей и зазоров = рабочая область; высота модуля кратна baseline. */
export function assertGridConvergence(
  resolved: ResolvedModularGrid,
  epsilon = 0.05,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const { spec, contentBox, moduleWidth, moduleHeight, columnGap, rowGap, baseline } = resolved;
  const sumW = spec.columns * moduleWidth + (spec.columns - 1) * columnGap;
  const sumH = spec.rows * moduleHeight + (spec.rows - 1) * rowGap;
  if (Math.abs(sumW - contentBox.w) > epsilon) {
    errors.push(`Ширина: модули+зазоры ${sumW.toFixed(3)} ≠ content ${contentBox.w.toFixed(3)}`);
  }
  if (Math.abs(sumH - contentBox.h) > epsilon) {
    errors.push(`Высота: модули+зазоры ${sumH.toFixed(3)} ≠ content ${contentBox.h.toFixed(3)}`);
  }
  if (baseline.step > 0) {
    const rem = Math.abs(moduleHeight / baseline.step - Math.round(moduleHeight / baseline.step));
    if (rem > 1e-6) {
      errors.push(`Высота модуля ${moduleHeight} не кратна baseline ${baseline.step}`);
    }
    const gapRem = Math.abs(rowGap / baseline.step - Math.round(rowGap / baseline.step));
    if (rowGap > 0 && gapRem > 1e-6) {
      errors.push(`Межряд ${rowGap} не кратен baseline ${baseline.step}`);
    }
  }
  if (moduleWidth <= 0 || moduleHeight <= 0) {
    errors.push('Модуль нулевого размера');
  }
  return { ok: errors.length === 0, errors };
}

export function previewTypeArea(
  pageW: number,
  pageH: number,
  margins: GeviertMargins,
  side: 'left' | 'right' = 'right',
): Rect {
  const ta = geviertTypeArea({ w: pageW, h: pageH }, margins, side);
  return { x: ta.x, y: ta.y, w: ta.w, h: ta.h };
}
