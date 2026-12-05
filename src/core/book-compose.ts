import type {
  Asset,
  Chapter,
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  LayoutVersion,
  PageLayout,
  Rect,
  ScoreBreakdown,
  TypeStyle,
} from './schema';
import { createId } from './schema';
import { buildGridGeometry, contentBoxForPage, type GridGeometry } from './grid';
import { createRng, shuffleInPlace } from './rng';
import { geometrySignature, layoutDistance, scorePageLayout } from './scoring';
import type { TextMeasurer } from './typography';
import { breakRulesFromComposition } from './pagination';
import {
  groupChapterSections,
  planBook,
  slotToPageType,
  type SectionBundle,
} from './book-planner';
import { assignFacingSides, pairPagesIntoSpreads } from './spreads';
import { buildPosterSpread } from './poster-layout';
import { validatePageLayout } from './validation';
import {
  selectTemplates,
  type CompositionTemplate,
} from './composition-templates';
import {
  placeEditorialOnTemplate,
  rowEndAtY,
  rowIndexAtY,
  type BodyCursor,
} from './module-placement';
import { resolveModularGrid } from './modular-grid';
import { getBlueprint } from '../presets/modular-grids';

export interface ComposeBookOptions {
  seed: number;
  variantCount?: number;
  measurer: TextMeasurer;
  rejectedSignatures?: string[];
  preferPoster?: boolean;
  maxPages?: number;
}

export interface ComposeBookResult {
  versions: LayoutVersion[];
  warnings: string[];
}

/**
 * Многостраничная вёрстка: пагинация секций, развороты, плакаты,
 * колонтитулы и folio по главам. Не теряет обязательный контент —
 * при нехватке места открывает следующую полосу (до maxPages).
 * Композиция — через модульные шаблоны + скоринг.
 */
export async function composeBookVariants(
  design: DesignSystem,
  chapters: Chapter[],
  assets: Asset[],
  options: ComposeBookOptions,
): Promise<ComposeBookResult> {
  const variantCount = options.variantCount ?? 3;
  const maxPages = options.maxPages ?? 80;
  const rng = createRng(options.seed);
  const warnings: string[] = [];

  const hasHeading = chapters.some((c) => c.blocks.some((b) => b.role === 'heading' && b.text));
  const hasBody = chapters.some((c) => c.blocks.some((b) => b.role === 'body' && b.text));
  const hasImage = chapters.some((c) => c.blocks.some((b) => b.role === 'image'));
  if (!hasHeading || !hasBody || !hasImage) {
    return {
      versions: [],
      warnings: ['Нужны заголовок, основной текст и хотя бы одно изображение'],
    };
  }

  const grids = design.gridCandidates.filter((g) => g.columns >= 1 && g.rows >= 1);
  if (!grids.length) {
    return { versions: [], warnings: ['Нет подходящих сеток'] };
  }

  const gridOrder = shuffleInPlace([...grids], rng);
  const scored: Array<{ version: LayoutVersion; score: ScoreBreakdown }> = [];
  const seenBookSigs = new Set<string>();

  for (let v = 0; v < Math.max(variantCount * 4, 8); v++) {
    if (scored.length >= variantCount * 2) break;
    const grid = gridOrder[v % gridOrder.length];
    const preferPoster = options.preferPoster ?? v % 2 === 0;
    const templateBias = v;

    const built = await composeOneBook({
      design,
      chapters,
      assets,
      gridId: grid.id,
      measurer: options.measurer,
      preferPoster,
      maxPages,
      seed: options.seed + v * 17,
      templateBias,
    });
    if (!built.pages.length) continue;

    const reportIssues = built.pages.flatMap((page) => {
      const box =
        page.pageType === 'poster'
          ? { x: 0, y: 0, w: design.page.width, h: design.page.height }
          : contentBoxForPage(design, page.side);
      return validatePageLayout(page, box, {
        allowOverlap: page.pageType === 'poster',
        design,
        contentBlocks: chapters.flatMap((c) => c.blocks),
        requireModuleSnap: page.pageType === 'poster' ? false : 'warning',
      }).issues;
    });
    if (reportIssues.some((i) => i.severity === 'error')) continue;

    const completeness = checkCompleteness(chapters, built.pages);
    if (!completeness.ok) {
      warnings.push(...completeness.warnings);
      continue;
    }

    const bookSig = built.pages.map((p) => geometrySignature(p)).join('||');
    if (seenBookSigs.has(bookSig)) continue;
    seenBookSigs.add(bookSig);

    const score = scoreBook(built.pages, design, options.rejectedSignatures);
    const version: LayoutVersion = {
      id: createId('ver'),
      seed: options.seed + v,
      designSystemRevision: 'swiss-editorial-v2',
      pages: built.pages,
      spreads: built.spreads,
      score,
      createdAt: new Date().toISOString(),
      label: `Вариант ${scored.length + 1}`,
    };
    scored.push({ version, score });
    warnings.push(...built.warnings);
  }

  scored.sort((a, b) => b.score.total - a.score.total);
  const diversified = diversifyVersions(scored, variantCount);
  if (diversified.length < 2) {
    warnings.push('Валидных различных вариантов книги меньше двух');
  }

  return {
    versions: diversified.map((item, index) => ({
      ...item.version,
      label: `Вариант ${index + 1}`,
    })),
    warnings: [...new Set(warnings)],
  };
}

/** Подставляет поля/baseline, согласованные с выбранным blueprint сетки. */
function designForGrid(design: DesignSystem, gridId: string): DesignSystem {
  const bp = getBlueprint(gridId);
  if (!bp) return design;
  try {
    const resolved = resolveModularGrid({
      pageWidth: design.page.width,
      pageHeight: design.page.height,
      blueprint: bp,
      baseline: design.baseline.step,
    });
    return {
      ...design,
      margins: resolved.margins,
      baseline: resolved.baseline,
    };
  } catch {
    return design;
  }
}

async function composeOneBook(input: {
  design: DesignSystem;
  chapters: Chapter[];
  assets: Asset[];
  gridId: string;
  measurer: TextMeasurer;
  preferPoster: boolean;
  maxPages: number;
  seed: number;
  templateBias: number;
}): Promise<{ pages: PageLayout[]; spreads: ReturnType<typeof pairPagesIntoSpreads>; warnings: string[] }> {
  const design = designForGrid(input.design, input.gridId);
  const { chapters, assets, measurer } = input;
  const warnings: string[] = [];
  const plan = planBook(design, chapters, {
    preferPoster: input.preferPoster,
    chapterOpensOnRight: design.page.facingPages,
  });
  const gridSpec =
    design.gridCandidates.find((g) => g.id === input.gridId) ??
    (() => {
      const bp = getBlueprint(input.gridId);
      if (!bp) return design.gridCandidates[0];
      try {
        return resolveModularGrid({
          pageWidth: design.page.width,
          pageHeight: design.page.height,
          blueprint: bp,
          baseline: design.baseline.step,
        }).spec;
      } catch {
        return design.gridCandidates[0];
      }
    })();
  if (!gridSpec) {
    return { pages: [], spreads: [], warnings: ['Нет сетки для вёрстки'] };
  }
  const breakRules = breakRulesFromComposition(design.rules);

  const sectionMap = new Map<string, SectionBundle>();
  for (const chapter of chapters) {
    for (const section of groupChapterSections(chapter)) {
      sectionMap.set(section.id, section);
    }
  }

  const chrome = collectChrome(chapters);
  const pages: PageLayout[] = [];
  let folio = 1;

  // Очередь «хвостов» body, не влезших на предыдущую полосу
  let pendingBody: BodyCursor | null = null;
  let pendingSection: SectionBundle | null = null;

  for (const slot of plan.slots) {
    if (pages.length >= input.maxPages) {
      warnings.push('Достигнут лимит полос — остаток контента не размещён');
      break;
    }

    if (slot.kind === 'poster' && design.page.facingPages && slot.posterImageId) {
      // Сначала сбросить pending body на обычные полосы
      while (pendingBody && pages.length < input.maxPages) {
        const cont = await buildEditorialPage({
          design,
          gridSpec,
          section: pendingSection!,
          assets,
          measurer,
          breakRules,
          pageIndex: pages.length,
          folioNumber: folio,
          chapterId: slot.chapterId,
          chapterTitle: slot.chapterTitle,
          pageType: 'editorial',
          chrome,
          bodyCursor: pendingBody,
          includeSectionHead: false,
          templateBias: input.templateBias,
        });
        pages.push(cont.page);
        folio += 1;
        pendingBody = cont.remainingBody;
        warnings.push(...cont.warnings);
      }

      if (pages.length + 1 >= input.maxPages) break;

      // Плакат занимает две полосы; выровнять на левую сторону разворота
      if (design.page.facingPages) {
        const sideProbe = assignFacingSides(
          [
            ...pages,
            {
              id: 'probe',
              pageType: 'editorial',
              pageIndex: pages.length,
              side: 'single',
              gridId: gridSpec.id,
              blocks: [],
              warnings: [],
            },
          ],
          true,
          plan.chapterOpensOnRight,
        );
        const nextSide = sideProbe[pages.length]?.side;
        if (nextSide === 'right') {
          // Нужна левая — вставим пустую правую? Проще: текущая станет left после assign.
          // Если следующая должна быть right, добавим blank left-equivalent by pushing spacer editorial? 
          // assignFacingSides with chapterOpensOnRight: even index = right.
          // Poster needs left then right = odd index then even+1... 
          // Index N should be left → N % 2 === 1 when chapterOpensOnRight.
          if (pages.length % 2 === 0) {
            // pages.length is even → next is right; skip blank by placing a thin continuation page? 
            // Add blank page to shift.
            const blank = makeBlankPage({
              design,
              gridId: gridSpec.id,
              pageIndex: pages.length,
              folioNumber: folio,
              chapterId: slot.chapterId,
              chapterTitle: slot.chapterTitle,
              chrome,
            });
            pages.push(blank);
            folio += 1;
          }
        }
      }

      const section = sectionMap.get(slot.sectionIds[0] ?? '');
      const image = section?.blocks.find((b) => b.id === slot.posterImageId);
      const headline = slot.posterHeadlineId
        ? section?.blocks.find((b) => b.id === slot.posterHeadlineId)
        : section?.blocks.find((b) => b.role === 'heading');
      const caption = image
        ? section?.blocks.find((b) => b.role === 'caption' && b.linkedTo === image.id)
        : undefined;

      if (image) {
        const poster = await buildPosterSpread({
          design,
          leftPageIndex: pages.length,
          rightPageIndex: pages.length + 1,
          chapterId: slot.chapterId,
          chapterTitle: slot.chapterTitle,
          image,
          asset: assets.find((a) => a.id === image.assetId || a.id === image.id),
          headline,
          caption,
          gridId: gridSpec.id,
          measurer,
          folioLeft: folio,
          folioRight: folio + 1,
          runningHeaderText: chrome.runningHeader?.text ?? slot.chapterTitle,
        });
        pages.push(poster.left, poster.right);
        folio += 2;
        warnings.push(...poster.warnings);
        // Текстовое тело секции плаката, если длинное — в очередь
        const body = section?.blocks.find((b) => b.role === 'body' && b.text?.trim());
        if (body?.text && body.text.length > 0) {
          pendingBody = { block: body, offset: 0 };
          pendingSection = section ?? null;
        }
        continue;
      }
    }

    // Редакционные / opener / photo-led
    for (const sectionId of slot.sectionIds) {
      const section = sectionMap.get(sectionId);
      if (!section) continue;

      let bodyCursor: BodyCursor | null = pendingBody?.block.sectionId === section.id || !pendingBody
        ? pendingBody
        : null;
      if (pendingBody && pendingBody.block.sectionId !== section.id) {
        // Сначала добить хвост предыдущей секции
        while (pendingBody && pages.length < input.maxPages) {
          const cont = await buildEditorialPage({
            design,
            gridSpec,
            section: pendingSection!,
            assets,
            measurer,
            breakRules,
            pageIndex: pages.length,
            folioNumber: folio,
            chapterId: pendingSection!.chapterId,
            chapterTitle: pendingSection!.chapterTitle,
            pageType: 'editorial',
            chrome,
            bodyCursor: pendingBody,
            includeSectionHead: false,
            templateBias: input.templateBias,
          });
          pages.push(cont.page);
          folio += 1;
          pendingBody = cont.remainingBody;
          warnings.push(...cont.warnings);
        }
        bodyCursor = null;
      }

      const body = section.blocks.find((b) => b.role === 'body' && b.text?.trim());
      if (!bodyCursor && body) {
        bodyCursor = { block: body, offset: 0 };
      }

      let includeHead = true;
      const imageQueue = section.blocks.filter((b) => b.role === 'image').map((b) => b.id);
      let imageCursor = 0;
      let guard = 0;
      do {
        if (pages.length >= input.maxPages) break;
        const remainingImages = imageQueue.slice(imageCursor);
        const pageResult = await buildEditorialPage({
          design,
          gridSpec,
          section,
          assets,
          measurer,
          breakRules,
          pageIndex: pages.length,
          folioNumber: folio,
          chapterId: slot.chapterId,
          chapterTitle: slot.chapterTitle,
          pageType: slotToPageType(slot.kind),
          chrome,
          bodyCursor,
          includeSectionHead: includeHead,
          imageIds: remainingImages,
          templateBias: input.templateBias + guard,
        });
        pages.push(pageResult.page);
        folio += 1;
        bodyCursor = pageResult.remainingBody;
        pendingBody = bodyCursor;
        pendingSection = bodyCursor ? section : null;
        warnings.push(...pageResult.warnings);
        includeHead = false;
        if (pageResult.placedImageIds.length) {
          const lastId = pageResult.placedImageIds[pageResult.placedImageIds.length - 1];
          imageCursor = imageQueue.indexOf(lastId) + 1;
        } else if (remainingImages.length) {
          // Шаблон не взял фото — сдвигаем очередь, чтобы не зациклиться
          imageCursor += 1;
          warnings.push('Фото не размещено выбранным шаблоном — пробуем следующее');
        } else {
          imageCursor = imageQueue.length;
        }
        guard += 1;
      } while ((bodyCursor || imageCursor < imageQueue.length) && guard < 40);
    }
  }

  // Добить хвост
  while (pendingBody && pendingSection && pages.length < input.maxPages) {
    const cont = await buildEditorialPage({
      design,
      gridSpec,
      section: pendingSection,
      assets,
      measurer,
      breakRules,
      pageIndex: pages.length,
      folioNumber: folio,
      chapterId: pendingSection.chapterId,
      chapterTitle: pendingSection.chapterTitle,
      pageType: 'editorial',
      chrome,
      bodyCursor: pendingBody,
      includeSectionHead: false,
      templateBias: input.templateBias,
    });
    pages.push(cont.page);
    folio += 1;
    pendingBody = cont.remainingBody;
    warnings.push(...cont.warnings);
    if (!pendingBody) pendingSection = null;
  }

  if (pendingBody) {
    warnings.push('Часть текста не размещена из‑за лимита полос');
  }

  const sided = assignFacingSides(pages, design.page.facingPages, plan.chapterOpensOnRight);
  // После смены стороны сдвигаем блоки на Δ полей (inner/outer) и обновляем folio align
  const finalPages = sided.map((page, index) => {
    // Сторона, с которой полоса была собрана в buildEditorialPage
    const builtSide: PageLayout['side'] = !design.page.facingPages
      ? 'single'
      : page.pageIndex % 2 === 0
        ? 'right'
        : 'left';
    const fromGeo = buildGridGeometry(design, gridSpec, builtSide);
    const toGeo = buildGridGeometry(design, gridSpec, page.side);
    const remapped = remapBlocksToSide(page, fromGeo, toGeo);
    return {
      ...remapped,
      pageIndex: index,
      exportName: `${String(remapped.folioNumber ?? index + 1).padStart(3, '0')} — ${remapped.chapterTitle ?? 'книга'} · ${pageTypeRu(remapped.pageType)} · ${sideRu(remapped.side)}`,
    };
  });

  const spreads = pairPagesIntoSpreads(finalPages, {
    facingPages: design.page.facingPages,
    chapterOpensOnRight: plan.chapterOpensOnRight,
  });

  return { pages: finalPages, spreads, warnings };
}

function remapBlocksToSide(
  page: PageLayout,
  fromGeometry: GridGeometry,
  toGeometry: GridGeometry,
): PageLayout {
  if (page.pageType === 'poster') return page;
  const dx = toGeometry.contentBox.x - fromGeometry.contentBox.x;
  const dy = toGeometry.contentBox.y - fromGeometry.contentBox.y;
  const box = toGeometry.contentBox;
  const blocks = page.blocks.map((block) => {
    let rect = {
      ...block.rect,
      x: block.rect.x + dx,
      y: block.rect.y + dy,
    };
    if (block.styleId === 'folio') {
      const alignRight = page.side === 'right';
      const w = rect.w;
      rect = {
        ...rect,
        x: alignRight ? box.x + box.w - w : box.x,
      };
    }
    return { ...block, rect };
  });
  return { ...page, blocks };
}

async function buildEditorialPage(input: {
  design: DesignSystem;
  gridSpec: DesignSystem['gridCandidates'][number];
  section: SectionBundle;
  assets: Asset[];
  measurer: TextMeasurer;
  breakRules: ReturnType<typeof breakRulesFromComposition>;
  pageIndex: number;
  folioNumber: number;
  chapterId: string;
  chapterTitle: string;
  pageType: PageLayout['pageType'];
  chrome: ReturnType<typeof collectChrome>;
  bodyCursor: BodyCursor | null;
  includeSectionHead: boolean;
  /** Оставшиеся изображения секции (движок возьмёт столько, сколько нужно шаблону). */
  imageIds?: string[];
  templateBias?: number;
}): Promise<{
  page: PageLayout;
  remainingBody: BodyCursor | null;
  warnings: string[];
  placedImageIds: string[];
}> {
  const { design, section, measurer, breakRules } = input;
  const facing = design.page.facingPages;
  const side: PageLayout['side'] = !facing
    ? 'single'
    : input.pageIndex % 2 === 0
      ? 'right'
      : 'left';
  const geometry = buildGridGeometry(design, input.gridSpec, side);
  const box = geometry.contentBox;
  const pageId = createId('page');
  const chromeBlocks: LayoutBlock[] = [];
  const warnings: string[] = [];
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!bodyStyle || !captionStyle) {
    return {
      page: emptyPage(pageId, input, side),
      remainingBody: input.bodyCursor,
      warnings: ['Нет стилей body/caption'],
      placedImageIds: [],
    };
  }

  let workTop = box.y;
  let workBottom = box.y + box.h;

  const headerText =
    input.chrome.runningHeader?.text?.trim() ||
    (facing ? input.chapterTitle : '');
  if (headerText) {
    const style = design.typeStyles.runningHeader ?? captionStyle;
    const content: ContentBlock = input.chrome.runningHeader ?? {
      id: `__running_${input.chapterId}`,
      role: 'runningHeader',
      text: headerText,
      priority: 10,
      chapterId: input.chapterId,
      order: -2,
    };
    // Колонтитул — верхний ряд модулей (или узкая полоса по ширине сетки)
    const headerRowEnd = Math.min(geometry.spec.rows, rowIndexAtY(geometry, workTop, 'ceil') + 1);
    const headerRowStart = rowIndexAtY(geometry, workTop, 'ceil');
    const headerRect =
      headerRowEnd > headerRowStart
        ? {
            x: box.x,
            y: geometry.rows[headerRowStart]?.y ?? workTop,
            w: box.w,
            h: style.lineHeight * 1.2,
          }
        : { x: box.x, y: workTop, w: box.w, h: style.lineHeight * 1.2 };
    const placed = await placeText({
      content: { ...content, text: headerText },
      styleId: 'runningHeader',
      style,
      rect: headerRect,
      pageId,
      measurer,
      blocks: chromeBlocks,
    });
    if (placed) {
      workTop = placed.y + placed.h + design.baseline.step * 0.25;
      // Снап workTop к следующему ряду
      const nextRow = rowIndexAtY(geometry, workTop, 'ceil');
      if (geometry.rows[nextRow]) workTop = geometry.rows[nextRow].y;
    }
  }

  const folioText = String(input.folioNumber);
  {
    const style = design.typeStyles.folio ?? captionStyle;
    const h = style.lineHeight * 1.2;
    const alignRight = side === 'right';
    const folioContent: ContentBlock = {
      id: `__folio_${input.folioNumber}`,
      role: 'folio',
      text: folioText,
      priority: 10,
      chapterId: input.chapterId,
      order: -1,
    };
    const w = Math.min(box.w * 0.25, geometry.columns[0]?.w ?? 80);
    const placed = await placeText({
      content: folioContent,
      styleId: 'folio',
      style: { ...style, align: alignRight ? 'right' : 'left' },
      rect: {
        x: alignRight ? box.x + box.w - w : box.x,
        y: workBottom - h,
        w,
        h,
      },
      pageId,
      measurer,
      blocks: chromeBlocks,
    });
    if (placed) {
      workBottom = placed.y - design.baseline.step * 0.5;
      workBottom = geometry.rows[Math.max(0, rowEndAtY(geometry, workBottom) - 1)]
        ? geometry.rows[rowEndAtY(geometry, workBottom) - 1].y +
          geometry.rows[rowEndAtY(geometry, workBottom) - 1].h
        : workBottom;
      // Нижняя граница = низ последнего полностью вмещающегося ряда
      const endIdx = rowEndAtY(geometry, placed.y - 1);
      if (endIdx > 0) {
        const last = geometry.rows[endIdx - 1];
        workBottom = last.y + last.h;
      }
    }
  }

  if (input.chrome.footnotes.length && input.includeSectionHead) {
    const style = design.typeStyles.footnote ?? captionStyle;
    const joined = input.chrome.footnotes.map((f) => f.text ?? '').filter(Boolean).join('\n');
    const first = input.chrome.footnotes[0];
    const estH = Math.min(
      workBottom - workTop,
      style.lineHeight * Math.min(5, input.chrome.footnotes.length + 1),
    );
    if (estH >= style.lineHeight && first && joined) {
      const placed = await placeText({
        content: { ...first, text: joined },
        styleId: 'footnote',
        style,
        rect: { x: box.x, y: workBottom - estH, w: box.w, h: estH },
        pageId,
        measurer,
        blocks: chromeBlocks,
      });
      if (placed) {
        const endIdx = rowEndAtY(geometry, placed.y - 1);
        if (endIdx > 0) {
          const last = geometry.rows[endIdx - 1];
          workBottom = last.y + last.h;
        } else {
          workBottom = placed.y;
        }
      }
    }
  }

  const availableImages = input.imageIds ?? [];
  const inventory = {
    hasHeading: section.blocks.some((b) => b.role === 'heading' && b.text?.trim()),
    hasBody: Boolean(input.bodyCursor?.block.text?.slice(input.bodyCursor.offset).trim()),
    imageCount: availableImages.length,
    hasFact: section.blocks.some((b) => b.role === 'fact' && b.text?.trim()),
    hasQuote: section.blocks.some((b) => b.role === 'quote' && b.text?.trim()),
    includeSectionHead: input.includeSectionHead,
  };

  let templates = selectTemplates(inventory, geometry.spec.columns, geometry.spec.rows);
  if (!templates.length) {
    // Fallback: ослабить требования к фото
    templates = selectTemplates(
      { ...inventory, imageCount: Math.min(1, availableImages.length) },
      geometry.spec.columns,
      geometry.spec.rows,
    );
  }
  if (!templates.length && inventory.hasBody) {
    templates = selectTemplates(
      {
        hasHeading: false,
        hasBody: true,
        imageCount: 0,
        hasFact: false,
        hasQuote: false,
        includeSectionHead: false,
      },
      geometry.spec.columns,
      geometry.spec.rows,
    );
  }

  // Смещаем порядок шаблонов по bias для разнообразия вариантов книги
  const bias = input.templateBias ?? 0;
  if (templates.length) {
    const rot = ((bias % templates.length) + templates.length) % templates.length;
    templates = [...templates.slice(rot), ...templates.slice(0, rot)];
  }

  type Candidate = {
    template: CompositionTemplate;
    layoutBlocks: LayoutBlock[];
    remainingBody: BodyCursor | null;
    warnings: string[];
    placedImageIds: string[];
    score: ScoreBreakdown;
  };
  const candidates: Candidate[] = [];
  const maxTry = Math.min(templates.length, 6);

  for (let i = 0; i < maxTry; i++) {
    const template = templates[i];
    const imageSlots = template.regions.filter((r) => r.role === 'image').length;
    const imageIds = availableImages.slice(0, imageSlots);
    const placed = await placeEditorialOnTemplate({
      design,
      geometry,
      template,
      sectionId: section.id,
      blocks: section.blocks,
      assets: input.assets,
      measurer,
      pageId,
      bodyCursor: input.bodyCursor,
      includeSectionHead: input.includeSectionHead,
      imageIds,
      breakRules,
      workTop,
      workBottom,
    });
    const allBlocks = [...chromeBlocks, ...placed.layoutBlocks];
    const probePage: PageLayout = {
      id: pageId,
      pageType: input.pageType,
      pageIndex: input.pageIndex,
      side,
      gridId: input.gridSpec.id,
      blocks: allBlocks,
      warnings: placed.warnings,
      chapterId: input.chapterId,
      chapterTitle: input.chapterTitle,
      folioNumber: input.folioNumber,
    };
    const report = validatePageLayout(probePage, box, {
      design,
      contentBlocks: section.blocks,
      requireModuleSnap: 'warning',
    });
    if (!report.ok) continue;
    const score = scorePageLayout(probePage, box, { design, geometry });
    candidates.push({
      template,
      layoutBlocks: allBlocks,
      remainingBody: placed.remainingBody,
      warnings: [...placed.warnings, `Шаблон: ${template.nameRu}`],
      placedImageIds: placed.placedImageIds,
      score,
    });
  }

  candidates.sort((a, b) => b.score.total - a.score.total);
  const best = candidates[0];

  if (!best) {
    // Минимальный fallback: пустая полоса с chrome, body остаётся
    warnings.push('Не удалось подобрать композиционный шаблон');
    const page: PageLayout = {
      id: pageId,
      pageType: input.pageType,
      pageIndex: input.pageIndex,
      side,
      gridId: input.gridSpec.id,
      blocks: chromeBlocks,
      warnings,
      chapterId: input.chapterId,
      chapterTitle: input.chapterTitle,
      folioNumber: input.folioNumber,
      exportName: `${String(input.folioNumber).padStart(3, '0')} — ${input.chapterTitle} · ${pageTypeRu(input.pageType)} · ${sideRu(side)}`,
    };
    return {
      page,
      remainingBody: input.bodyCursor,
      warnings,
      placedImageIds: [],
    };
  }

  const page: PageLayout = {
    id: pageId,
    pageType: input.pageType,
    pageIndex: input.pageIndex,
    side,
    gridId: input.gridSpec.id,
    blocks: best.layoutBlocks,
    warnings: best.warnings,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioNumber,
    exportName: `${String(input.folioNumber).padStart(3, '0')} — ${input.chapterTitle} · ${pageTypeRu(input.pageType)} · ${sideRu(side)}`,
  };

  return {
    page,
    remainingBody: best.remainingBody,
    warnings: best.warnings,
    placedImageIds: best.placedImageIds,
  };
}

function collectChrome(chapters: Chapter[]) {
  const runningHeader = chapters
    .flatMap((c) => c.blocks)
    .find((b) => b.role === 'runningHeader' && b.text?.trim());
  const footnotes = chapters.flatMap((c) =>
    c.blocks.filter((b) => b.role === 'footnote' && b.text?.trim()),
  );
  return { runningHeader, footnotes };
}

function makeBlankPage(input: {
  design: DesignSystem;
  gridId: string;
  pageIndex: number;
  folioNumber: number;
  chapterId: string;
  chapterTitle: string;
  chrome: ReturnType<typeof collectChrome>;
}): PageLayout {
  const side: PageLayout['side'] = input.pageIndex % 2 === 0 ? 'right' : 'left';
  return {
    id: createId('page'),
    pageType: 'editorial',
    pageIndex: input.pageIndex,
    side,
    gridId: input.gridId,
    blocks: [],
    warnings: ['Пустая полоса для выравнивания разворота'],
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioNumber,
    exportName: `${String(input.folioNumber).padStart(3, '0')} — ${input.chapterTitle} · пустая · ${sideRu(side)}`,
  };
}

function emptyPage(
  pageId: string,
  input: { pageIndex: number; folioNumber: number; chapterId: string; chapterTitle: string; pageType: PageLayout['pageType']; gridSpec: { id: string } },
  side: PageLayout['side'],
): PageLayout {
  return {
    id: pageId,
    pageType: input.pageType,
    pageIndex: input.pageIndex,
    side,
    gridId: input.gridSpec.id,
    blocks: [],
    warnings: [],
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioNumber,
  };
}

async function placeText(args: {
  content: ContentBlock;
  styleId: string;
  style: TypeStyle;
  rect: Rect;
  pageId: string;
  measurer: TextMeasurer;
  blocks: LayoutBlock[];
  sectionId?: string;
}): Promise<Rect | null> {
  const text = args.content.text ?? '';
  if (!text.trim()) return null;
  const measure = await args.measurer([
    { id: args.styleId, text, width: args.rect.w, style: args.style },
  ]);
  const height = Math.min(
    args.rect.h,
    Math.max(args.style.lineHeight, measure[0]?.height ?? args.style.lineHeight),
  );
  const rect = { ...args.rect, h: height };
  args.blocks.push({
    id: createId('lb'),
    contentId: args.content.id,
    pageId: args.pageId,
    rect,
    styleId: args.styleId,
    textRange: [0, text.length],
    sectionId: args.sectionId ?? args.content.sectionId,
  });
  return rect;
}

function checkCompleteness(
  chapters: Chapter[],
  pages: PageLayout[],
): { ok: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const placed = new Map<string, number>(); // contentId → covered end offset / 1 for non-text

  for (const page of pages) {
    for (const block of page.blocks) {
      if (block.styleId === 'folio' || block.styleId === 'runningHeader') continue;
      if (block.textRange) {
        const prev = placed.get(block.contentId) ?? 0;
        placed.set(block.contentId, Math.max(prev, block.textRange[1]));
      } else {
        placed.set(block.contentId, 1);
      }
    }
  }

  for (const chapter of chapters) {
    for (const block of chapter.blocks) {
      if (
        block.role === 'runningHeader' ||
        block.role === 'folio' ||
        block.role === 'footnote'
      ) {
        continue;
      }
      if (block.role === 'image') {
        if (!placed.has(block.id)) {
          warnings.push(`Изображение ${block.id} не размещено`);
        }
        continue;
      }
      if (block.role === 'caption' || block.role === 'credit') {
        // подпись желательна, но не блокирует ok если фото на плакате без места
        continue;
      }
      if (block.text?.trim()) {
        const covered = placed.get(block.id) ?? 0;
        if (covered < block.text.length) {
          // heading/kicker могут быть опущены на continuation pages — обязательны heading+body
          if (block.role === 'body' || block.role === 'heading') {
            warnings.push(
              `Текст «${block.role}» размещён не полностью (${covered}/${block.text.length})`,
            );
          }
        }
      }
    }
  }

  const ok = warnings.length === 0;
  return { ok, warnings };
}

function scoreBook(
  pages: PageLayout[],
  design: DesignSystem,
  rejected?: string[],
): ScoreBreakdown {
  if (!pages.length) {
    return {
      referenceFit: 0,
      hierarchy: 0,
      imageIntegrity: 0,
      balance: 0,
      rhythm: 0,
      novelty: 0,
      total: 0,
    };
  }
  const scores = pages.map((page) => {
    const box =
      page.pageType === 'poster'
        ? { x: 0, y: 0, w: design.page.width, h: design.page.height }
        : contentBoxForPage(design, page.side);
    return scorePageLayout(page, box, {
      rejectedSignatures: rejected,
      design,
    });
  });
  const avg = (key: keyof ScoreBreakdown) =>
    scores.reduce((a, s) => a + s[key], 0) / scores.length;

  // Ритм разворотов: чередование плотности
  let rhythmBonus = 0.5;
  if (pages.length >= 2) {
    const fills = pages.map((p) => {
      const area = p.blocks.reduce((a, b) => a + b.rect.w * b.rect.h, 0);
      return area / Math.max(1, design.page.width * design.page.height);
    });
    let alternations = 0;
    for (let i = 1; i < fills.length; i++) {
      if ((fills[i] - 0.45) * (fills[i - 1] - 0.45) < 0) alternations += 1;
    }
    rhythmBonus = Math.min(1, 0.4 + alternations / fills.length);
  }

  return {
    referenceFit: avg('referenceFit'),
    hierarchy: avg('hierarchy'),
    imageIntegrity: avg('imageIntegrity'),
    balance: avg('balance'),
    rhythm: rhythmBonus,
    novelty: avg('novelty'),
    total:
      avg('referenceFit') * 0.25 +
      avg('hierarchy') * 0.25 +
      avg('imageIntegrity') * 0.15 +
      avg('balance') * 0.15 +
      rhythmBonus * 0.15 +
      avg('novelty') * 0.05,
  };
}

function diversifyVersions(
  scored: Array<{ version: LayoutVersion; score: ScoreBreakdown }>,
  count: number,
): Array<{ version: LayoutVersion; score: ScoreBreakdown }> {
  const selected: Array<{ version: LayoutVersion; score: ScoreBreakdown }> = [];
  for (const item of scored) {
    if (selected.length >= count) break;
    const pageA = item.version.pages[0];
    if (!pageA) continue;
    const tooClose = selected.some((s) => {
      const pageB = s.version.pages[0];
      if (!pageB) return false;
      if (s.version.pages.length !== item.version.pages.length) return false;
      return layoutDistance(pageA, pageB) < 0.3;
    });
    if (tooClose) continue;
    const sig = item.version.pages.map((p) => geometrySignature(p)).join('||');
    if (selected.some((s) => s.version.pages.map((p) => geometrySignature(p)).join('||') === sig)) {
      continue;
    }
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

function pageTypeRu(t: PageLayout['pageType']): string {
  switch (t) {
    case 'poster':
      return 'плакат';
    case 'chapter-opener':
      return 'начало главы';
    case 'photo-led':
      return 'фотополоса';
    case 'cover':
      return 'обложка';
    case 'gallery':
      return 'галерея';
    case 'colophon':
      return 'выходные';
    default:
      return 'редакционная';
  }
}

function sideRu(side: PageLayout['side']): string {
  if (side === 'left') return 'левая';
  if (side === 'right') return 'правая';
  return 'полоса';
}
