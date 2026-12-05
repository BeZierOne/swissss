import type { Asset, BookProject, DesignSystem, ImportedMaterial, LayoutVersion } from './schema';
import { SCHEMA_VERSION, createId } from './schema';
import { materialsToChapter, parsePlainText } from './content';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { generateEditorialVariants, type GeneratePageResult } from './candidates';
import { composeBookVariants, type ComposeBookResult } from './book-compose';
import type { TextMeasurer } from './typography';
import { createHeuristicMeasurer } from './typography';
import { buildAutoGridCandidates, type PageFormatKind } from './grid-auto';
import { getBlueprint } from '../presets/modular-grids';

export function buildProjectFromMaterials(
  title: string,
  materials: ImportedMaterial[],
  assets: Asset[],
  design?: DesignSystem,
): BookProject {
  const texts = materials.filter((m) => m.kind === 'text');
  const images = materials.filter((m) => m.kind === 'image');

  const normalized: ImportedMaterial[] = [];
  if (texts.length === 1 && texts[0].text.includes('\n')) {
    const parsed = parsePlainText(texts[0].text, title);
    normalized.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Заголовок',
      text: parsed.title,
      roleHint: 'heading',
    });
    normalized.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Текст',
      text: parsed.paragraphs.join('\n\n'),
      roleHint: 'body',
    });
  } else {
    normalized.push(...texts);
  }
  normalized.push(...images);

  const chapter = materialsToChapter(normalized, createId('ch'), title);
  const assetMap = new Map<string, Asset>();
  for (const asset of assets) assetMap.set(asset.id, asset);
  for (const image of images) {
    if (!assetMap.has(image.id)) {
      assetMap.set(image.id, {
        id: image.id,
        kind: 'image',
        width: image.width,
        height: image.height,
        name: image.name,
        sourceRef: image.sourceRef,
        dataUrl: image.dataUrl,
      });
    }
  }

  // Синтетические блоки для авто-folio / колонтитула (рендер ищет contentId)
  ensureChromeBlocks(chapter);

  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId('book'),
    title,
    design: design ?? createSwissEditorialDesign(),
    chapters: [chapter],
    assets: [...assetMap.values()],
    versions: [],
    locks: [],
  };
}

function ensureChromeBlocks(chapter: ReturnType<typeof materialsToChapter>): void {
  if (!chapter.blocks.some((b) => b.role === 'runningHeader')) {
    chapter.blocks.push({
      id: `__running_${chapter.id}`,
      role: 'runningHeader',
      text: chapter.title,
      priority: 10,
      chapterId: chapter.id,
      order: -2,
    });
  }
}

/**
 * Переранжирует gridCandidates по составу контента (Авто).
 * Если forcedGridId задан — этот пресет первым, остальные по скору.
 */
export function applyContentAwareGrids(
  project: BookProject,
  options?: {
    format?: PageFormatKind;
    forcedGridId?: string | 'auto';
    limit?: number;
  },
): BookProject {
  const format =
    options?.format ??
    inferFormatFromPage(project.design.page.width, project.design.page.height);
  const bodySize = project.design.typeStyles.body?.size ?? 10;
  const baseline = project.design.baseline.step;
  const auto = buildAutoGridCandidates({
    chapters: project.chapters,
    assets: project.assets,
    format,
    pageWidth: project.design.page.width,
    pageHeight: project.design.page.height,
    bodySize,
    baseline,
    forcedBlueprintId: options?.forcedGridId ?? 'auto',
    limit: options?.limit ?? 8,
  });
  if (!auto.specs.length) return project;
  const primary = auto.primary;
  return {
    ...project,
    design: {
      ...project.design,
      margins: primary?.margins ?? project.design.margins,
      baseline: primary?.baseline ?? project.design.baseline,
      gridCandidates: auto.specs,
    },
  };
}

function inferFormatFromPage(width: number, height: number): PageFormatKind {
  const ratio = width / height;
  if (Math.abs(ratio - 1) < 0.05) return 'square';
  if (height < 650) return 'a5-portrait';
  return 'a4-portrait';
}

/** Русское имя сетки по gridId полосы. */
export function gridLabelRu(gridId: string): string {
  const bp = getBlueprint(gridId);
  return bp?.nameRu ?? gridId;
}

/** Однополосные варианты (этап 2, совместимость). */
export async function composeFirstPageVariants(
  project: BookProject,
  options?: {
    seed?: number;
    variantCount?: number;
    measurer?: TextMeasurer;
    forcedGridId?: string | 'auto';
    format?: PageFormatKind;
  },
): Promise<GeneratePageResult & { project: BookProject }> {
  const chapter = project.chapters[0];
  if (!chapter) {
    return { versions: [], warnings: ['Нет главы'], project };
  }
  const prepared = applyContentAwareGrids(project, {
    forcedGridId: options?.forcedGridId ?? 'auto',
    format: options?.format,
  });
  const result = await generateEditorialVariants(prepared.design, chapter, prepared.assets, {
    seed: options?.seed ?? 42,
    variantCount: options?.variantCount ?? 4,
    measurer: options?.measurer ?? createHeuristicMeasurer(),
  });

  const next: BookProject = {
    ...prepared,
    versions: result.versions,
    activeVersionId: result.versions[0]?.id,
  };
  return { ...result, project: next };
}

/** Многостраничные варианты книги (этап 3). */
export async function composeBookProjectVariants(
  project: BookProject,
  options?: {
    seed?: number;
    variantCount?: number;
    measurer?: TextMeasurer;
    preferPoster?: boolean;
    maxPages?: number;
    forcedGridId?: string | 'auto';
    format?: PageFormatKind;
  },
): Promise<ComposeBookResult & { project: BookProject }> {
  if (!project.chapters.length) {
    return { versions: [], warnings: ['Нет главы'], project };
  }

  // Гарантируем chrome-блоки во всех главах
  for (const chapter of project.chapters) ensureChromeBlocks(chapter);

  const prepared = applyContentAwareGrids(project, {
    forcedGridId: options?.forcedGridId ?? 'auto',
    format: options?.format,
  });

  const result = await composeBookVariants(prepared.design, prepared.chapters, prepared.assets, {
    seed: options?.seed ?? 42,
    variantCount: options?.variantCount ?? 3,
    measurer: options?.measurer ?? createHeuristicMeasurer(),
    preferPoster: options?.preferPoster ?? prepared.design.rules.maxPosterSpreadsInARow > 0,
    maxPages: options?.maxPages ?? 80,
  });

  // Добавляем folio-заглушки в главы для рендера авто-номеров
  const folioIds = new Set<string>();
  for (const version of result.versions) {
    for (const page of version.pages) {
      for (const block of page.blocks) {
        if (block.styleId === 'folio' && block.contentId.startsWith('__folio_')) {
          folioIds.add(block.contentId);
        }
        if (
          block.styleId === 'runningHeader' &&
          block.contentId.startsWith('__running_')
        ) {
          folioIds.add(block.contentId);
        }
      }
    }
  }
  const chapter = prepared.chapters[0];
  if (chapter) {
    for (const id of folioIds) {
      if (chapter.blocks.some((b) => b.id === id)) continue;
      if (id.startsWith('__folio_')) {
        const num = id.replace('__folio_', '');
        chapter.blocks.push({
          id,
          role: 'folio',
          text: num,
          priority: 5,
          chapterId: chapter.id,
          order: -1,
        });
      }
    }
  }

  const next: BookProject = {
    ...prepared,
    versions: result.versions,
    activeVersionId: result.versions[0]?.id,
  };
  return { ...result, project: next };
}

export function getActiveVersion(project: BookProject): LayoutVersion | undefined {
  if (project.activeVersionId) {
    return project.versions.find((v) => v.id === project.activeVersionId);
  }
  return project.versions[0];
}
