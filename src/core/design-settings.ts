import type { DesignSystem, GridSpec, TypeStyle } from './schema';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from './units';

export type PageFormatId = 'a4-portrait' | 'a5-portrait' | 'square';
export type DensityId = 'airy' | 'normal' | 'dense';

export interface StripDesignSettings {
  format: PageFormatId;
  /** Поля страницы в мм (одинаковые со всех сторон для UI). */
  marginMm: number;
  /** Предпочтительное число колонок (фильтр кандидатов сетки). */
  columns: number;
  fontFamily: string;
  headingSize: number;
  bodySize: number;
  captionSize: number;
  density: DensityId;
}

export const DEFAULT_STRIP_DESIGN_SETTINGS: StripDesignSettings = {
  format: 'a4-portrait',
  marginMm: 19,
  columns: 4,
  fontFamily: 'PT Sans',
  headingSize: 22,
  bodySize: 10,
  captionSize: 8,
  density: 'normal',
};

const FORMAT_SIZES: Record<PageFormatId, { width: number; height: number }> = {
  'a4-portrait': { width: A4_WIDTH_PT, height: A4_HEIGHT_PT },
  'a5-portrait': { width: mmToPt(148), height: mmToPt(210) },
  square: { width: mmToPt(210), height: mmToPt(210) },
};

const DENSITY_MARGIN_SCALE: Record<DensityId, number> = {
  airy: 1.2,
  normal: 1,
  dense: 0.75,
};

const DENSITY_BASELINE: Record<DensityId, number> = {
  airy: 14,
  normal: 12,
  dense: 11,
};

export function applyStripDesignSettings(
  settings: StripDesignSettings,
  base: DesignSystem = createSwissEditorialDesign(),
): DesignSystem {
  const page = FORMAT_SIZES[settings.format];
  const marginPt = mmToPt(settings.marginMm) * DENSITY_MARGIN_SCALE[settings.density];
  const family = settings.fontFamily.trim() || 'PT Sans';

  const heading = scaleType(base.typeStyles.heading, family, settings.headingSize, 1.18, 'Bold', 'left');
  const subheading = scaleType(
    base.typeStyles.subheading ?? base.typeStyles.body,
    family,
    Math.max(11, Math.round(settings.headingSize * 0.55)),
    1.25,
    'Regular',
    'left',
  );
  const body = scaleType(base.typeStyles.body, family, settings.bodySize, 1.4, 'Regular', 'justify');
  const caption = scaleType(
    base.typeStyles.caption,
    family,
    settings.captionSize,
    1.35,
    'Regular',
    'left',
  );

  const preferred = Math.min(12, Math.max(2, Math.round(settings.columns)));
  const gridCandidates = filterGridsByColumns(base.gridCandidates, preferred);

  return {
    ...base,
    page: {
      ...base.page,
      width: page.width,
      height: page.height,
      facingPages: false,
    },
    margins: {
      top: marginPt,
      bottom: marginPt * 1.1,
      inner: marginPt,
      outer: marginPt * 0.9,
    },
    baseline: {
      step: DENSITY_BASELINE[settings.density],
      offset: 0,
    },
    gridCandidates,
    typeStyles: {
      ...base.typeStyles,
      heading,
      subheading,
      body,
      caption,
    },
    rules: {
      ...base.rules,
      minBodySize: Math.min(settings.bodySize, base.rules.minBodySize),
      maxBodySize: Math.max(settings.bodySize, base.rules.maxBodySize),
    },
  };
}

function scaleType(
  base: TypeStyle | undefined,
  family: string,
  size: number,
  lineRatio: number,
  style: string,
  align: TypeStyle['align'],
): TypeStyle {
  return {
    family,
    style: base?.style ?? style,
    size,
    lineHeight: Math.round(size * lineRatio * 10) / 10,
    tracking: base?.tracking ?? 0,
    align: base?.align ?? align,
  };
}

/** Оставляет сетки с нужным числом колонок; если пусто — ближайшие. */
export function filterGridsByColumns(grids: GridSpec[], columns: number): GridSpec[] {
  const exact = grids.filter((g) => g.columns === columns);
  if (exact.length) return exact;
  const sorted = [...grids].sort(
    (a, b) => Math.abs(a.columns - columns) - Math.abs(b.columns - columns),
  );
  const nearest = sorted[0]?.columns;
  return nearest == null ? grids : grids.filter((g) => g.columns === nearest);
}

export const FORMAT_LABELS: Record<PageFormatId, string> = {
  'a4-portrait': 'A4 · книжная',
  'a5-portrait': 'A5 · книжная',
  square: 'Квадрат 210×210',
};

export const DENSITY_LABELS: Record<DensityId, string> = {
  airy: 'Воздушная',
  normal: 'Обычная',
  dense: 'Плотная',
};
