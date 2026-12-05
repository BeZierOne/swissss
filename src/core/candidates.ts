import type {
  Asset,
  Chapter,
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  LayoutVersion,
  PageLayout,
  ScoreBreakdown,
  TypeStyle,
} from './schema';
import { createId } from './schema';
import { buildGridGeometry, type GridGeometry } from './grid';
import { createRng, pickIndex, shuffleInPlace } from './rng';
import {
  dedupeBySignature,
  geometrySignature,
  layoutDistance,
  scorePageLayout,
} from './scoring';
import type { TextMeasurer } from './typography';
import { breakRulesFromComposition } from './pagination';
import { validatePageLayout } from './validation';
import { selectTemplates, type CompositionTemplate } from './composition-templates';
import {
  placeEditorialOnTemplate,
  rowEndAtY,
  rowIndexAtY,
  type BodyCursor,
} from './module-placement';
import { groupChapterSections } from './book-planner';

export interface GeneratePageOptions {
  seed: number;
  beam?: number;
  maxCandidates?: number;
  variantCount?: number;
  measurer: TextMeasurer;
  rejectedSignatures?: string[];
}

export interface GeneratePageResult {
  versions: LayoutVersion[];
  warnings: string[];
}

/**
 * Однополосные варианты: перебор пар (сетка × шаблон), скоринг, дедуп.
 */
export async function generateEditorialVariants(
  design: DesignSystem,
  chapter: Chapter,
  assets: Asset[],
  options: GeneratePageOptions,
): Promise<GeneratePageResult> {
  const beam = options.beam ?? 32;
  const maxCandidates = options.maxCandidates ?? 120;
  const variantCount = options.variantCount ?? 4;
  const rng = createRng(options.seed);
  const warnings: string[] = [];
  const breakRules = breakRulesFromComposition(design.rules);

  const sections = groupChapterSections(chapter);
  const section = sections[0];
  if (!section) {
    return { versions: [], warnings: ['Нет смыслового блока'] };
  }

  const hasHeading = section.blocks.some((b) => b.role === 'heading' && b.text);
  const hasBody = section.blocks.some((b) => b.role === 'body' && b.text);
  const hasImage = section.blocks.some((b) => b.role === 'image');

  if (!hasHeading || !hasBody || !hasImage) {
    return {
      versions: [],
      warnings: ['Нужны заголовок, основной текст и хотя бы одно изображение'],
    };
  }

  const bodyBlock = section.blocks.find((b) => b.role === 'body' && b.text)!;
  const imageIds = section.blocks.filter((b) => b.role === 'image').map((b) => b.id);
  const grids = shuffleInPlace(
    [...design.gridCandidates.filter((g) => g.columns >= 2 && g.rows >= 3)],
    rng,
  );
  if (!grids.length) {
    return { versions: [], warnings: ['Нет подходящих сеток'] };
  }

  const scored: Array<{ page: PageLayout; score: ScoreBreakdown; templateId: string }> = [];
  let attempts = 0;

  for (const grid of grids) {
    if (scored.length >= beam || attempts >= maxCandidates) break;
    const geometry = buildGridGeometry(design, grid, 'single');
    const inventory = {
      hasHeading: true,
      hasBody: true,
      imageCount: imageIds.length,
      hasFact: section.blocks.some((b) => b.role === 'fact' && b.text?.trim()),
      hasQuote: section.blocks.some((b) => b.role === 'quote' && b.text?.trim()),
      includeSectionHead: true,
    };
    let templates = selectTemplates(inventory, geometry.spec.columns, geometry.spec.rows);
    if (!templates.length) {
      templates = selectTemplates(
        { ...inventory, imageCount: Math.min(1, imageIds.length) },
        geometry.spec.columns,
        geometry.spec.rows,
      );
    }
    templates = shuffleInPlace([...templates], rng);

    for (const template of templates) {
      if (scored.length >= beam || attempts >= maxCandidates) break;
      attempts += 1;
      const page = await tryBuildTemplatePage({
        design,
        geometry,
        template,
        sectionId: section.id,
        blocks: section.blocks,
        assets,
        measurer: options.measurer,
        breakRules,
        bodyCursor: { block: bodyBlock, offset: 0 },
        imageIds,
        pageIndex: scored.length,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
      });
      if (!page) continue;
      const report = validatePageLayout(page, geometry.contentBox, {
        design,
        contentBlocks: section.blocks,
        requireModuleSnap: 'warning',
      });
      if (!report.ok) continue;
      const score = scorePageLayout(page, geometry.contentBox, {
        rejectedSignatures: options.rejectedSignatures,
        design,
        geometry,
      });
      scored.push({ page, score, templateId: template.id });
    }
  }

  scored.sort((a, b) => b.score.total - a.score.total);
  const unique = dedupeBySignature(scored);
  const diversified = diversify(unique, variantCount);
  if (diversified.length < 2) {
    warnings.push('Валидных различных вариантов меньше двух');
  }

  return {
    versions: diversified.map((item, index) => ({
      id: createId('ver'),
      seed: options.seed + index,
      designSystemRevision: 'swiss-editorial-v2',
      pages: [item.page],
      spreads: [{ id: createId('spr'), singlePageId: item.page.id, kind: 'editorial' as const }],
      score: item.score,
      createdAt: new Date().toISOString(),
      label: `Вариант ${index + 1}`,
    })),
    warnings,
  };
}

async function tryBuildTemplatePage(input: {
  design: DesignSystem;
  geometry: GridGeometry;
  template: CompositionTemplate;
  sectionId: string;
  blocks: ContentBlock[];
  assets: Asset[];
  measurer: TextMeasurer;
  breakRules: ReturnType<typeof breakRulesFromComposition>;
  bodyCursor: BodyCursor;
  imageIds: string[];
  pageIndex: number;
  chapterId: string;
  chapterTitle: string;
}): Promise<PageLayout | null> {
  const { design, geometry, template, measurer } = input;
  const box = geometry.contentBox;
  const pageId = createId('page');
  const chromeBlocks: LayoutBlock[] = [];
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!bodyStyle || !captionStyle || !design.typeStyles.heading) return null;

  let workTop = box.y;
  let workBottom = box.y + box.h;

  // Лёгкий folio для однополосного режима
  {
    const style = design.typeStyles.folio ?? captionStyle;
    const h = style.lineHeight * 1.2;
    const folioContent: ContentBlock = {
      id: `__folio_1`,
      role: 'folio',
      text: '1',
      priority: 10,
      chapterId: input.chapterId,
      order: -1,
    };
    await placeChromeText({
      content: folioContent,
      styleId: 'folio',
      style,
      rect: { x: box.x, y: workBottom - h, w: Math.min(60, box.w * 0.2), h },
      pageId,
      measurer,
      blocks: chromeBlocks,
    });
    const endIdx = rowEndAtY(geometry, workBottom - h - 1);
    if (endIdx > 0) {
      const last = geometry.rows[endIdx - 1];
      workBottom = last.y + last.h;
    }
  }

  const nextRow = rowIndexAtY(geometry, workTop, 'ceil');
  if (geometry.rows[nextRow]) workTop = geometry.rows[nextRow].y;

  const imageSlots = template.regions.filter((r) => r.role === 'image').length;
  const placed = await placeEditorialOnTemplate({
    design,
    geometry,
    template,
    sectionId: input.sectionId,
    blocks: input.blocks,
    assets: input.assets,
    measurer,
    pageId,
    bodyCursor: input.bodyCursor,
    includeSectionHead: true,
    imageIds: input.imageIds.slice(0, Math.max(1, imageSlots)),
    breakRules: input.breakRules,
    workTop,
    workBottom,
  });

  const blocks = [...chromeBlocks, ...placed.layoutBlocks];
  if (!blocks.some((b) => b.styleId === 'heading') || !blocks.some((b) => b.styleId === 'body')) {
    return null;
  }
  if (!blocks.some((b) => b.styleId === 'image')) return null;

  return {
    id: pageId,
    pageType: 'editorial',
    pageIndex: input.pageIndex,
    side: 'single',
    gridId: geometry.spec.id,
    blocks,
    warnings: [...placed.warnings, `Шаблон: ${template.nameRu}`],
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: 1,
  };
}

async function placeChromeText(args: {
  content: ContentBlock;
  styleId: string;
  style: TypeStyle;
  rect: { x: number; y: number; w: number; h: number };
  pageId: string;
  measurer: TextMeasurer;
  blocks: LayoutBlock[];
}): Promise<void> {
  const text = args.content.text ?? '';
  if (!text.trim()) return;
  const measure = await args.measurer([
    { id: args.styleId, text, width: args.rect.w, style: args.style },
  ]);
  const height = Math.min(
    args.rect.h,
    Math.max(args.style.lineHeight, measure[0]?.height ?? args.style.lineHeight),
  );
  args.blocks.push({
    id: createId('lb'),
    contentId: args.content.id,
    pageId: args.pageId,
    rect: { ...args.rect, h: height },
    styleId: args.styleId,
    textRange: [0, text.length],
  });
}

function diversify(
  scored: Array<{ page: PageLayout; score: ScoreBreakdown }>,
  count: number,
): Array<{ page: PageLayout; score: ScoreBreakdown }> {
  const selected: Array<{ page: PageLayout; score: ScoreBreakdown }> = [];
  for (const item of scored) {
    if (selected.length >= count) break;
    const tooClose = selected.some((s) => layoutDistance(s.page, item.page) < 0.35);
    if (tooClose) continue;
    const sig = geometrySignature(item.page);
    if (selected.some((s) => geometrySignature(s.page) === sig)) continue;
    selected.push(item);
  }
  if (selected.length < Math.min(count, scored.length)) {
    for (const item of scored) {
      if (selected.length >= count) break;
      if (!selected.includes(item)) selected.push(item);
    }
  }
  return selected;
}

export function pickRandomSeed(seedBase = Date.now()): number {
  return createRng(seedBase)() * 1e9 >>> 0;
}

export function unusedPick(rng: () => number, n: number): number {
  return pickIndex(rng, n);
}
