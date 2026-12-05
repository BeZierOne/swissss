/**
 * Автовыбор модульной сетки Бокмана по составу контента и формату.
 * Пользователь не обязан выбирать сетку: движок ранжирует пресеты.
 */

import type { Asset, Chapter, DesignSystem, GridSpec } from './schema';
import type { ModularGridBlueprint, GridUseCase } from './modular-grid';
import { resolveModularGrid } from './modular-grid';
import { blueprintsForFormat } from '../presets/modular-grids';
import type { PageFormatId } from './design-settings';

export type PageFormatKind = PageFormatId;

export interface ContentProfile {
  bodyChars: number;
  headingCount: number;
  sectionCount: number;
  imageCount: number;
  /** portrait | landscape | square — доминирующий тип кадра */
  dominantAspect: 'portrait' | 'landscape' | 'square' | 'mixed' | 'none';
  captionChars: number;
  factCount: number;
  quoteCount: number;
  format: PageFormatKind;
  bodySize: number;
  baseline: number;
}

export interface RankedGrid {
  blueprint: ModularGridBlueprint;
  spec: GridSpec;
  margins: DesignSystem['margins'];
  baseline: DesignSystem['baseline'];
  score: number;
  reasons: string[];
}

export function analyzeContentProfile(input: {
  chapters: Chapter[];
  assets: Asset[];
  format: PageFormatKind;
  bodySize: number;
  baseline: number;
}): ContentProfile {
  const blocks = input.chapters.flatMap((c) => c.blocks);
  const bodyChars = blocks
    .filter((b) => b.role === 'body' && b.text)
    .reduce((a, b) => a + (b.text?.length ?? 0), 0);
  const headingCount = blocks.filter((b) => b.role === 'heading' && b.text?.trim()).length;
  const sectionIds = new Set(
    blocks.map((b) => b.sectionId).filter((id): id is string => Boolean(id)),
  );
  const images = blocks.filter((b) => b.role === 'image');
  const imageCount = images.length;
  const captionChars = blocks
    .filter((b) => b.role === 'caption' && b.text)
    .reduce((a, b) => a + (b.text?.length ?? 0), 0);
  const factCount = blocks.filter((b) => b.role === 'fact' && b.text?.trim()).length;
  const quoteCount = blocks.filter((b) => b.role === 'quote' && b.text?.trim()).length;

  const aspects: Array<'portrait' | 'landscape' | 'square'> = [];
  for (const img of images) {
    const asset = input.assets.find((a) => a.id === img.assetId || a.id === img.id);
    if (!asset) continue;
    const ratio = asset.width / Math.max(1, asset.height);
    if (ratio > 1.15) aspects.push('landscape');
    else if (ratio < 0.87) aspects.push('portrait');
    else aspects.push('square');
  }
  let dominantAspect: ContentProfile['dominantAspect'] = 'none';
  if (aspects.length) {
    const counts = { portrait: 0, landscape: 0, square: 0 };
    for (const a of aspects) counts[a] += 1;
    const entries = Object.entries(counts) as Array<[keyof typeof counts, number]>;
    entries.sort((a, b) => b[1] - a[1]);
    if (entries[0][1] === entries[1]?.[1]) dominantAspect = 'mixed';
    else dominantAspect = entries[0][0];
  }

  return {
    bodyChars,
    headingCount,
    sectionCount: Math.max(sectionIds.size, headingCount || 1),
    imageCount,
    dominantAspect,
    captionChars,
    factCount,
    quoteCount,
    format: input.format,
    bodySize: input.bodySize,
    baseline: input.baseline,
  };
}

function scoreBlueprint(
  bp: ModularGridBlueprint,
  profile: ContentProfile,
): { score: number; reasons: string[] } {
  let score = 40;
  const reasons: string[] = [];

  // Длинный текст без фото → 2–3 колонки, меньше рядов
  if (profile.imageCount === 0 && profile.bodyChars > 1200) {
    if (bp.columns >= 2 && bp.columns <= 3) {
      score += 35;
      reasons.push('длинный текст → 2–3 колонки');
    }
    if (bp.uses.includes('text')) {
      score += 15;
      reasons.push('пресет для текста');
    }
    if (bp.columns >= 6) score -= 25;
  }

  // Много фото → более мелкая модульная сетка (4–6+ колонок/рядов)
  if (profile.imageCount >= 3) {
    if (bp.columns >= 4 && bp.rows >= 5) {
      score += 30;
      reasons.push('много фото → мелкая сетка');
    }
    if (bp.uses.includes('album') || bp.uses.includes('magazine')) {
      score += 12;
      reasons.push('альбом/журнал');
    }
    if (bp.columns <= 2) score -= 20;
  }

  // 1–2 фото: средняя сетка 3–4 колонки
  if (profile.imageCount >= 1 && profile.imageCount <= 2) {
    if (bp.columns >= 3 && bp.columns <= 4) {
      score += 22;
      reasons.push('1–2 фото → 3–4 колонки');
    }
    if (bp.uses.includes('magazine') || bp.uses.includes('album')) score += 8;
  }

  // Пропорции кадров
  if (profile.dominantAspect === 'landscape' && bp.columns >= bp.rows) {
    score += 10;
    reasons.push('альбомные кадры');
  }
  if (profile.dominantAspect === 'portrait' && bp.rows >= bp.columns) {
    score += 10;
    reasons.push('портретные кадры');
  }
  if (profile.dominantAspect === 'square' && Math.abs(bp.columns - bp.rows) <= 1) {
    score += 10;
    reasons.push('квадратные кадры / модули');
  }

  // Фактоиды / цитаты → нужна колонка под врезку (≥3)
  if ((profile.factCount > 0 || profile.quoteCount > 0) && bp.columns >= 3) {
    score += 12;
    reasons.push('врезки → ≥3 колонок');
  }

  // Много заголовков / секций → гибкая сетка с рядами
  if (profile.headingCount >= 2 || profile.sectionCount >= 2) {
    if (bp.rows >= 5) {
      score += 10;
      reasons.push('несколько блоков → больше рядов');
    }
  }

  // Квадратный формат страницы — пресеты square уже отфильтрованы;
  // предпочитаем более равномерные модули
  if (profile.format === 'square' && Math.abs(bp.columns - bp.rows) <= 2) {
    score += 8;
  }

  // Крупный кегль → меньше колонок (мера строки)
  if (profile.bodySize >= 11 && bp.columns <= 3) {
    score += 8;
    reasons.push('крупный кегль → шире колонки');
  }
  if (profile.bodySize <= 9 && bp.columns >= 3) {
    score += 6;
  }

  // Длинные подписи → место под caption-ряд
  if (profile.captionChars > 200 && bp.rows >= 5) {
    score += 8;
    reasons.push('длинные подписи → больше рядов');
  }

  // Предпочтительный дефолт формата — лёгкий бонус
  if (bp.defaultFor?.includes(profile.format)) {
    score += 5;
  }

  return { score, reasons };
}

/**
 * Ранжирует все пресеты формата; возвращает разрешённые сетки (лучшие первые).
 */
export function rankGridCandidates(
  profile: ContentProfile,
  pageWidth: number,
  pageHeight: number,
  options?: { limit?: number; blueprints?: ModularGridBlueprint[] },
): RankedGrid[] {
  const list = options?.blueprints ?? blueprintsForFormat(profile.format);
  const ranked: RankedGrid[] = [];

  for (const bp of list) {
    try {
      const resolved = resolveModularGrid({
        pageWidth,
        pageHeight,
        blueprint: bp,
        baseline: profile.baseline,
      });
      const { score, reasons } = scoreBlueprint(bp, profile);
      ranked.push({
        blueprint: bp,
        spec: resolved.spec,
        margins: resolved.margins,
        baseline: resolved.baseline,
        score,
        reasons,
      });
    } catch {
      // неразрешима при данном baseline
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  const limit = options?.limit ?? ranked.length;
  return ranked.slice(0, limit);
}

/** Собирает gridCandidates для DesignSystem: топ N по профилю (+ опционально принудительный). */
export function buildAutoGridCandidates(input: {
  chapters: Chapter[];
  assets: Asset[];
  format: PageFormatKind;
  pageWidth: number;
  pageHeight: number;
  bodySize: number;
  baseline: number;
  /** Если задан — этот blueprint первым (ручной override). */
  forcedBlueprintId?: string | 'auto';
  limit?: number;
}): { profile: ContentProfile; ranked: RankedGrid[]; specs: GridSpec[]; primary: RankedGrid | null } {
  const profile = analyzeContentProfile({
    chapters: input.chapters,
    assets: input.assets,
    format: input.format,
    bodySize: input.bodySize,
    baseline: input.baseline,
  });

  let ranked = rankGridCandidates(profile, input.pageWidth, input.pageHeight, {
    limit: input.limit ?? 8,
  });

  if (input.forcedBlueprintId && input.forcedBlueprintId !== 'auto') {
    const forced = ranked.find((r) => r.blueprint.id === input.forcedBlueprintId);
    const all = rankGridCandidates(profile, input.pageWidth, input.pageHeight);
    const forcedFull = all.find((r) => r.blueprint.id === input.forcedBlueprintId);
    if (forcedFull) {
      ranked = [forcedFull, ...ranked.filter((r) => r.blueprint.id !== forcedFull.blueprint.id)];
    } else if (forced) {
      ranked = [forced, ...ranked.filter((r) => r.blueprint.id !== forced.blueprint.id)];
    }
  }

  return {
    profile,
    ranked,
    specs: ranked.map((r) => r.spec),
    primary: ranked[0] ?? null,
  };
}

export function suggestUseCases(profile: ContentProfile): GridUseCase[] {
  if (profile.imageCount >= 3) return ['album', 'magazine'];
  if (profile.imageCount === 0) return ['text'];
  if (profile.factCount || profile.quoteCount) return ['magazine', 'text'];
  return ['magazine', 'album', 'text'];
}

/** Краткое описание профиля для UI. */
export function describeProfileRu(profile: ContentProfile): string {
  const parts: string[] = [];
  parts.push(`${profile.bodyChars} зн. текста`);
  if (profile.imageCount) parts.push(`${profile.imageCount} фото`);
  if (profile.factCount) parts.push(`${profile.factCount} фактоидов`);
  if (profile.quoteCount) parts.push(`${profile.quoteCount} цитат`);
  return parts.join(' · ');
}
