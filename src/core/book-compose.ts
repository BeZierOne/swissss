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
import { breakRulesFromComposition, fitTextRangeWithBreakRules } from './pagination';
import {
  groupChapterSections,
  planBook,
  slotToPageType,
  type SectionBundle,
} from './book-planner';
import { assignFacingSides, pairPagesIntoSpreads } from './spreads';
import { buildPosterSpread } from './poster-layout';
import { validatePageLayout } from './validation';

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

interface Pattern {
  id: string;
  imageSide: 'right' | 'left' | 'top' | 'none';
}

const PATTERNS: Pattern[] = [
  { id: 'photo-right', imageSide: 'right' },
  { id: 'photo-left', imageSide: 'left' },
  { id: 'photo-top', imageSide: 'top' },
  { id: 'text-led', imageSide: 'none' },
];

const SECTION_GAP = 16;

interface BodyCursor {
  block: ContentBlock;
  offset: number;
}

/**
 * Многостраничная вёрстка: пагинация секций, развороты, плакаты,
 * колонтитулы и folio по главам. Не теряет обязательный контент —
 * при нехватке места открывает следующую полосу (до maxPages).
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

  const patternOrder = shuffleInPlace([...PATTERNS], rng);
  const gridOrder = shuffleInPlace([...grids], rng);
  const scored: Array<{ version: LayoutVersion; score: ScoreBreakdown }> = [];

  for (let v = 0; v < Math.max(variantCount * 3, 6); v++) {
    if (scored.length >= variantCount * 2) break;
    const grid = gridOrder[v % gridOrder.length];
    const pattern = patternOrder[v % patternOrder.length];
    const preferPoster = options.preferPoster ?? v % 2 === 0;

    const built = await composeOneBook({
      design,
      chapters,
      assets,
      gridId: grid.id,
      pattern,
      measurer: options.measurer,
      preferPoster,
      maxPages,
      seed: options.seed + v * 17,
    });
    if (!built.pages.length) continue;

    const reportIssues = built.pages.flatMap((page) => {
      const box =
        page.pageType === 'poster'
          ? { x: 0, y: 0, w: design.page.width, h: design.page.height }
          : contentBoxForPage(design, page.side);
      return validatePageLayout(page, box, {
        allowOverlap: page.pageType === 'poster',
      }).issues;
    });
    if (reportIssues.some((i) => i.severity === 'error')) continue;

    const completeness = checkCompleteness(chapters, built.pages);
    if (!completeness.ok) {
      warnings.push(...completeness.warnings);
      continue;
    }

    const score = scoreBook(built.pages, design, options.rejectedSignatures);
    const version: LayoutVersion = {
      id: createId('ver'),
      seed: options.seed + v,
      designSystemRevision: 'swiss-editorial-v1',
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

async function composeOneBook(input: {
  design: DesignSystem;
  chapters: Chapter[];
  assets: Asset[];
  gridId: string;
  pattern: Pattern;
  measurer: TextMeasurer;
  preferPoster: boolean;
  maxPages: number;
  seed: number;
}): Promise<{ pages: PageLayout[]; spreads: ReturnType<typeof pairPagesIntoSpreads>; warnings: string[] }> {
  const { design, chapters, assets, pattern, measurer } = input;
  const warnings: string[] = [];
  const plan = planBook(design, chapters, {
    preferPoster: input.preferPoster,
    chapterOpensOnRight: design.page.facingPages,
  });
  const gridSpec =
    design.gridCandidates.find((g) => g.id === input.gridId) ?? design.gridCandidates[0];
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
          pattern,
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
            pattern,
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
        const nextImageId = imageCursor < imageQueue.length ? imageQueue[imageCursor] : undefined;
        const pageResult = await buildEditorialPage({
          design,
          gridSpec,
          pattern,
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
          imageId: nextImageId,
        });
        pages.push(pageResult.page);
        folio += 1;
        bodyCursor = pageResult.remainingBody;
        pendingBody = bodyCursor;
        pendingSection = bodyCursor ? section : null;
        warnings.push(...pageResult.warnings);
        includeHead = false;
        if (pageResult.placedImageId) {
          imageCursor = imageQueue.indexOf(pageResult.placedImageId) + 1;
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
      pattern,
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
  // Пересчитать геометрию полей для left/right: блоки уже в координатах single/left/right
  // buildEditorialPage использует side preview — пересоберём sides и имена
  const finalPages = sided.map((page, index) => {
    const geometry = buildGridGeometry(design, gridSpec, page.side);
    const remapped = remapBlocksToSide(page, geometry, design);
    return {
      ...remapped,
      pageIndex: index,
      exportName:
        remapped.exportName ??
        `${String(remapped.folioNumber ?? index + 1).padStart(3, '0')} — ${remapped.chapterTitle ?? 'книга'} · ${pageTypeRu(remapped.pageType)} · ${sideRu(remapped.side)}`,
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
  geometry: GridGeometry,
  design: DesignSystem,
): PageLayout {
  if (page.pageType === 'poster') return page;
  // Блоки строились относительно contentBox выбранной стороны на этапе build —
  // buildEditorialPage уже получает side. Здесь только обновим chrome folio align.
  void geometry;
  void design;
  return page;
}

async function buildEditorialPage(input: {
  design: DesignSystem;
  gridSpec: DesignSystem['gridCandidates'][number];
  pattern: Pattern;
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
  /** Следующее изображение секции для размещения на этой полосе. */
  imageId?: string;
}): Promise<{
  page: PageLayout;
  remainingBody: BodyCursor | null;
  warnings: string[];
  placedImageId?: string;
}> {
  const { design, pattern, section, measurer, breakRules } = input;
  const facing = design.page.facingPages;
  // Предварительная сторона по индексу (как в assignFacingSides)
  const side: PageLayout['side'] = !facing
    ? 'single'
    : input.pageIndex % 2 === 0
      ? 'right'
      : 'left';
  const geometry = buildGridGeometry(design, input.gridSpec, side);
  const box = geometry.contentBox;
  const pageId = createId('page');
  const blocks: LayoutBlock[] = [];
  const warnings: string[] = [];
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!bodyStyle || !captionStyle) {
    return {
      page: emptyPage(pageId, input, side),
      remainingBody: input.bodyCursor,
      warnings: ['Нет стилей body/caption'],
      placedImageId: undefined,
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
    const placed = await placeText({
      content: { ...content, text: headerText },
      styleId: 'runningHeader',
      style,
      rect: { x: box.x, y: workTop, w: box.w, h: style.lineHeight * 1.4 },
      pageId,
      measurer,
      blocks,
    });
    if (placed) workTop = placed.y + placed.h + 6;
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
    const w = Math.min(box.w * 0.25, 80);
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
      blocks,
    });
    if (placed) workBottom = placed.y - 8;
  }

  if (input.chrome.footnotes.length && input.includeSectionHead) {
    const style = design.typeStyles.footnote ?? captionStyle;
    const joined = input.chrome.footnotes.map((f) => f.text ?? '').filter(Boolean).join('\n');
    const first = input.chrome.footnotes[0];
    const estH = Math.min(workBottom - workTop, style.lineHeight * Math.min(5, input.chrome.footnotes.length + 1));
    if (estH >= style.lineHeight && first && joined) {
      const placed = await placeText({
        content: { ...first, text: joined },
        styleId: 'footnote',
        style,
        rect: { x: box.x, y: workBottom - estH, w: box.w, h: estH },
        pageId,
        measurer,
        blocks,
      });
      if (placed) workBottom = placed.y - 8;
    }
  }

  let cursorY = workTop;
  let remainingBody = input.bodyCursor;

  if (input.includeSectionHead) {
    const stack: Array<{ block?: ContentBlock; styleId: string }> = [
      { block: section.blocks.find((b) => b.role === 'kicker'), styleId: 'kicker' },
      { block: section.blocks.find((b) => b.role === 'heading'), styleId: 'heading' },
      { block: section.blocks.find((b) => b.role === 'subheading'), styleId: 'subheading' },
      { block: section.blocks.find((b) => b.role === 'lead'), styleId: 'lead' },
    ];
    for (const { block, styleId } of stack) {
      if (!block?.text) continue;
      const style = design.typeStyles[styleId] ?? bodyStyle;
      const available = workBottom - cursorY;
      if (available < style.lineHeight * breakRules.minBlockLinesBeforeBreak) {
        warnings.push(`Заголовок «${section.title}» перенесён — мало места`);
        break;
      }
      const placed = await placeText({
        content: block,
        styleId,
        style,
        rect: { x: box.x, y: cursorY, w: box.w, h: available },
        pageId,
        measurer,
        blocks,
        sectionId: section.id,
      });
      if (placed) cursorY = placed.y + placed.h + 4;
    }
  }

  let imageRect: Rect | null = null;
  let placedImageId: string | undefined;
  if (input.imageId) {
    const imageBlock = section.blocks.find((b) => b.id === input.imageId && b.role === 'image');
    if (imageBlock) {
      const remainingH = workBottom - cursorY;
      const sidePat = pattern.imageSide;
      if (sidePat === 'top' && remainingH > 120) {
        imageRect = { x: box.x, y: cursorY, w: box.w, h: Math.min(remainingH * 0.38, 220) };
        cursorY = imageRect.y + imageRect.h + 8;
      } else if ((sidePat === 'right' || sidePat === 'left') && remainingH > 100) {
        const imgW = box.w * 0.48;
        const imgH = Math.min(remainingH * 0.55, 260);
        imageRect = {
          x: sidePat === 'right' ? box.x + box.w - imgW : box.x,
          y: cursorY,
          w: imgW,
          h: imgH,
        };
      } else if (remainingH > 100) {
        const imgW = box.w * 0.45;
        const imgH = Math.min(remainingH * 0.4, 180);
        imageRect = { x: box.x + box.w - imgW, y: cursorY, w: imgW, h: imgH };
      }

      if (imageRect) {
        const asset = input.assets.find(
          (a) => a.id === imageBlock.assetId || a.id === imageBlock.id,
        );
        let frame = imageRect;
        const caption = section.blocks.find(
          (c) => c.role === 'caption' && c.linkedTo === imageBlock.id,
        );
        let captionRect: Rect | null = null;
        if (caption?.text) {
          const capH = captionStyle.lineHeight * 2;
          if (frame.h > capH + 24) {
            captionRect = {
              x: frame.x,
              y: frame.y + frame.h - capH,
              w: frame.w,
              h: capH,
            };
            frame = { ...frame, h: frame.h - capH - 6 };
          }
        }
        blocks.push({
          id: createId('lb'),
          contentId: imageBlock.id,
          pageId,
          rect: frame,
          styleId: 'image',
          imageCrop: fitImageCrop(asset, frame),
          sectionId: section.id,
        });
        placedImageId = imageBlock.id;
        if (captionRect && caption?.text) {
          await placeText({
            content: caption,
            styleId: 'caption',
            style: captionStyle,
            rect: captionRect,
            pageId,
            measurer,
            blocks,
            sectionId: section.id,
          });
        }
        imageRect = {
          x: frame.x,
          y: frame.y,
          w: frame.w,
          h: (captionRect ? captionRect.y + captionRect.h : frame.y + frame.h) - frame.y + 4,
        };
      }
    }
  }

  // Многоколоночный поток body, если колонок ≥ 2 и нет бокового фото
  const useColumns =
    geometry.columns.length >= 2 &&
    (!imageRect || pattern.imageSide === 'top' || pattern.imageSide === 'none');

  if (remainingBody?.block.text) {
    const fullText = remainingBody.block.text;
    const textFrom = remainingBody.offset;
    const sliceAll = fullText.slice(textFrom);

    if (useColumns && !imageRect) {
      const colHeights = geometry.columns.map(() => Math.max(0, workBottom - cursorY));
      const colBoxes = geometry.columns.map((col, i) => ({
        x: col.x,
        y: cursorY,
        w: col.w,
        h: colHeights[i],
      }));
      let offset = textFrom;
      let maxBottom = cursorY;
      for (let ci = 0; ci < colBoxes.length; ci++) {
        const col = colBoxes[ci];
        if (col.h < bodyStyle.lineHeight * breakRules.minBlockLinesBeforeBreak) break;
        const remaining = fullText.slice(offset);
        if (!remaining) break;
        const fitted = await fitTextRangeWithBreakRules(
          remaining,
          col.w,
          bodyStyle,
          col.h,
          measurer,
          ci < colBoxes.length - 1
            ? { ...breakRules, minOrphanLines: 1, minWidowLines: 1 }
            : breakRules,
        );
        if (fitted.deferred || fitted.range[1] <= fitted.range[0]) break;
        const absStart = offset + fitted.range[0];
        const absEnd = offset + fitted.range[1];
        const measured = await measurer([
          {
            id: `col${ci}`,
            text: fullText.slice(absStart, absEnd),
            width: col.w,
            style: bodyStyle,
          },
        ]);
        const h = Math.min(col.h, measured[0].height);
        blocks.push({
          id: createId('lb'),
          contentId: remainingBody.block.id,
          pageId,
          rect: { x: col.x, y: col.y, w: col.w, h },
          styleId: 'body',
          textRange: [absStart, absEnd],
          sectionId: section.id,
        });
        offset = absEnd;
        maxBottom = Math.max(maxBottom, col.y + h);
      }
      cursorY = maxBottom + SECTION_GAP;
      remainingBody =
        offset < fullText.length ? { block: remainingBody.block, offset } : null;
    } else {
      let bodyRect: Rect = {
        x: box.x,
        y: cursorY,
        w: box.w,
        h: workBottom - cursorY,
      };
      if (imageRect) {
        const avoided = avoidRect(bodyRect, imageRect);
        if (avoided) bodyRect = avoided;
      }
      if (bodyRect.h >= bodyStyle.lineHeight * breakRules.minBlockLinesBeforeBreak && bodyRect.w >= 60) {
        const fitted = await fitTextRangeWithBreakRules(
          sliceAll,
          bodyRect.w,
          bodyStyle,
          bodyRect.h,
          measurer,
          breakRules,
        );
        if (!fitted.deferred && fitted.range[1] > fitted.range[0]) {
          const absStart = textFrom + fitted.range[0];
          const absEnd = textFrom + fitted.range[1];
          const measured = await measurer([
            {
              id: 'body',
              text: fullText.slice(absStart, absEnd),
              width: bodyRect.w,
              style: bodyStyle,
            },
          ]);
          const placedBody: Rect = {
            ...bodyRect,
            h: Math.min(bodyRect.h, measured[0].height),
          };
          blocks.push({
            id: createId('lb'),
            contentId: remainingBody.block.id,
            pageId,
            rect: placedBody,
            styleId: 'body',
            textRange: [absStart, absEnd],
            sectionId: section.id,
          });
          cursorY = Math.max(
            cursorY,
            placedBody.y + placedBody.h + 8,
            imageRect ? imageRect.y + imageRect.h + 8 : 0,
          );
          remainingBody =
            absEnd < fullText.length ? { block: remainingBody.block, offset: absEnd } : null;
        } else if (fitted.deferred) {
          // Весь body на следующую — но если это единственный контент и заголовок уже стоит, ок
          remainingBody = { block: remainingBody.block, offset: textFrom };
        }
      } else if (sliceAll.length) {
        remainingBody = { block: remainingBody.block, offset: textFrom };
      }
    }
  }

  // Фактоиды / цитаты только на первой полосе секции
  if (input.includeSectionHead) {
    const extras = [
      ...section.blocks.filter((b) => b.role === 'fact' && b.text?.trim()).slice(0, 2),
      ...section.blocks.filter((b) => b.role === 'quote' && b.text?.trim()).slice(0, 2),
    ];
    for (const extra of extras) {
      const styleId = extra.role === 'quote' ? 'quote' : 'fact';
      const style = design.typeStyles[styleId] ?? bodyStyle;
      const maxH = Math.min(style.lineHeight * 4, workBottom - cursorY);
      if (maxH < style.lineHeight * breakRules.minBlockLinesBeforeBreak) {
        warnings.push(`Не хватило места для ${styleId} в «${section.title}»`);
        continue;
      }
      const placed = await placeText({
        content: extra,
        styleId,
        style,
        rect: { x: box.x, y: cursorY, w: box.w * 0.85, h: maxH },
        pageId,
        measurer,
        blocks,
        sectionId: section.id,
      });
      if (placed) cursorY = placed.y + placed.h + 8;
    }
  }

  const page: PageLayout = {
    id: pageId,
    pageType: input.pageType,
    pageIndex: input.pageIndex,
    side,
    gridId: input.gridSpec.id,
    blocks,
    warnings,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioNumber,
    exportName: `${String(input.folioNumber).padStart(3, '0')} — ${input.chapterTitle} · ${pageTypeRu(input.pageType)} · ${sideRu(side)}`,
  };

  return { page, remainingBody, warnings, placedImageId };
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

function fitImageCrop(
  asset: Asset | undefined,
  frame: { w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  if (!asset) return { x: 0, y: 0, w: 1, h: 1 };
  const targetRatio = frame.w / frame.h;
  const sourceRatio = asset.width / asset.height;
  if (sourceRatio > targetRatio) {
    const w = targetRatio / sourceRatio;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = sourceRatio / targetRatio;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

function avoidRect(body: Rect, image: Rect): Rect | null {
  const overlapX = !(body.x + body.w <= image.x || image.x + image.w <= body.x);
  const overlapY = !(body.y + body.h <= image.y || image.y + image.h <= body.y);
  if (!overlapX || !overlapY) return body;
  if (image.x > body.x + 40) {
    return { x: body.x, y: body.y, w: image.x - body.x - 8, h: body.h };
  }
  const rightX = image.x + image.w + 8;
  if (rightX < body.x + body.w - 40) {
    return { x: rightX, y: body.y, w: body.x + body.w - rightX, h: body.h };
  }
  const belowY = image.y + image.h + 8;
  if (belowY < body.y + body.h - 40) {
    return { x: body.x, y: belowY, w: body.w, h: body.y + body.h - belowY };
  }
  return null;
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
    return scorePageLayout(page, box, { rejectedSignatures: rejected });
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
