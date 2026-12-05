import type { DesignSystem, GridSpec, TypeStyle } from './schema';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from './units';
import {
  createDefaultTypeStyles,
  TEXT_STYLE_ROLES,
  type TextStyleRole,
} from './roles';

export type PageFormatId = 'a4-portrait' | 'a5-portrait' | 'square';
export type DensityId = 'airy' | 'normal' | 'dense';

export interface StripDesignSettings {
  format: PageFormatId;
  /** Поля страницы в мм (одинаковые со всех сторон для UI). */
  marginMm: number;
  /** Предпочтительное число колонок (фильтр кандидатов сетки). */
  columns: number;
  density: DensityId;
  /** Стиль каждой текстовой роли. */
  styles: Record<TextStyleRole, TypeStyle>;
}

export const DEFAULT_STRIP_DESIGN_SETTINGS: StripDesignSettings = {
  format: 'a4-portrait',
  marginMm: 19,
  columns: 4,
  density: 'normal',
  styles: createDefaultTypeStyles(),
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
  const preferred = Math.min(12, Math.max(2, Math.round(settings.columns)));
  const gridCandidates = filterGridsByColumns(base.gridCandidates, preferred);

  const typeStyles: Record<string, TypeStyle> = { ...base.typeStyles };
  for (const role of TEXT_STYLE_ROLES) {
    typeStyles[role] = { ...settings.styles[role] };
  }

  const bodySize = settings.styles.body.size;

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
    typeStyles,
    rules: {
      ...base.rules,
      minBodySize: Math.min(bodySize, base.rules.minBodySize),
      maxBodySize: Math.max(bodySize, base.rules.maxBodySize),
    },
  };
}

export function patchRoleStyle(
  settings: StripDesignSettings,
  role: TextStyleRole,
  patch: Partial<TypeStyle>,
): StripDesignSettings {
  return {
    ...settings,
    styles: {
      ...settings.styles,
      [role]: { ...settings.styles[role], ...patch },
    },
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

export const ALIGN_LABELS: Record<TypeStyle['align'], string> = {
  left: 'Влево',
  right: 'Вправо',
  center: 'По центру',
  justify: 'По ширине',
};
