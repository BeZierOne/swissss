import type { DesignSystem, GridSpec, TypeStyle } from './schema';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from './units';
import {
  BODY_FONT_ROLES,
  HEADING_FONT_ROLES,
  TEXT_STYLE_ROLES,
  createDefaultTypeStyles,
  type TextStyleRole,
} from './roles';

export type PageFormatId = 'a4-portrait' | 'a5-portrait' | 'square';
export type DensityId = 'airy' | 'normal' | 'dense';

export interface FontChoice {
  family: string;
  style: string;
}

export interface StripColors {
  paper: string;
  text: string;
  heading: string;
  accent: string;
}

/** Кегль / интерлиньяж / трекинг / выключка по роли (без семейства). */
export type RoleMetrics = Pick<TypeStyle, 'size' | 'lineHeight' | 'tracking' | 'align'>;

export interface StripDesignSettings {
  format: PageFormatId;
  marginMm: number;
  columns: number;
  density: DensityId;
  colors: StripColors;
  /** Развороты: зеркальные inner/outer поля, превью левая/правая. */
  facingPages: boolean;
  /** Разрешить плакатные развороты (изображение на две полосы). */
  allowPosterSpreads: boolean;
  /** Шрифт заголовков: kicker, heading, subheading, quote, fact. */
  headingFont: FontChoice;
  /** Шрифт текста: body, lead, caption, credit, footnote, колонтитул, folio. */
  bodyFont: FontChoice;
  metrics: Record<TextStyleRole, RoleMetrics>;
}

const defaultStyles = createDefaultTypeStyles();

function metricsFrom(style: TypeStyle): RoleMetrics {
  return {
    size: style.size,
    lineHeight: style.lineHeight,
    tracking: style.tracking,
    align: style.align,
  };
}

export const DEFAULT_STRIP_COLORS: StripColors = {
  paper: '#F7F5F2',
  text: '#161616',
  heading: '#161616',
  accent: '#2B2B2B',
};

export const DEFAULT_STRIP_DESIGN_SETTINGS: StripDesignSettings = {
  format: 'a4-portrait',
  marginMm: 19,
  columns: 4,
  density: 'normal',
  colors: { ...DEFAULT_STRIP_COLORS },
  facingPages: true,
  allowPosterSpreads: true,
  headingFont: { family: 'PT Sans', style: 'Bold' },
  bodyFont: { family: 'PT Sans', style: 'Regular' },
  metrics: Object.fromEntries(
    TEXT_STYLE_ROLES.map((role) => [role, metricsFrom(defaultStyles[role])]),
  ) as Record<TextStyleRole, RoleMetrics>,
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
    const font = HEADING_FONT_ROLES.includes(role) ? settings.headingFont : settings.bodyFont;
    // У heading по умолчанию Bold, у quote — Italic из метрик/пресета style не хранится в metrics —
    // начертание берём из группы, кроме quote/fact где сохраняем характер пресета через style группы.
    let styleName = font.style;
    if (role === 'quote' && !/italic/i.test(styleName)) {
      styleName = styleName.includes('Bold') ? 'Bold Italic' : 'Italic';
    }
    if (role === 'heading' || role === 'fact') {
      styleName = font.style;
    }
    if (role === 'kicker' || role === 'subheading') {
      styleName = font.style;
    }
    typeStyles[role] = {
      family: font.family,
      style: styleName,
      ...settings.metrics[role],
    };
  }
  // Для группы заголовков: fact/heading используют выбранное начертание группы;
  // quote пытается Italic-вариант того же семейства (fallback на style группы в loadFont).

  const bodySize = settings.metrics.body.size;

  return {
    ...base,
    page: {
      ...base.page,
      width: page.width,
      height: page.height,
      facingPages: settings.facingPages,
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
    colors: {
      paper: settings.colors.paper,
      text: settings.colors.text,
      heading: settings.colors.heading,
      accent: settings.colors.accent,
    },
    rules: {
      ...base.rules,
      minBodySize: Math.min(bodySize, base.rules.minBodySize),
      maxBodySize: Math.max(bodySize, base.rules.maxBodySize),
      maxPosterSpreadsInARow: settings.allowPosterSpreads ? base.rules.maxPosterSpreadsInARow : 0,
    },
  };
}

export function patchRoleMetrics(
  settings: StripDesignSettings,
  role: TextStyleRole,
  patch: Partial<RoleMetrics>,
): StripDesignSettings {
  return {
    ...settings,
    metrics: {
      ...settings.metrics,
      [role]: { ...settings.metrics[role], ...patch },
    },
  };
}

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

export { BODY_FONT_ROLES, HEADING_FONT_ROLES };
