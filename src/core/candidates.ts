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
import { buildGridGeometry, type GridGeometry } from './grid';
import { createRng, pickIndex, shuffleInPlace } from './rng';
import { geometrySignature, layoutDistance, scorePageLayout } from './scoring';
import type { TextMeasurer } from './typography';
import { fitTextRange } from './typography';
import { validatePageLayout } from './validation';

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

const SECTION_GAP = 18;

interface SectionBundle {
  id: string;
  title: string;
  blocks: ContentBlock[];
}

export async function generateEditorialVariants(
  design: DesignSystem,
  chapter: Chapter,
  assets: Asset[],
  options: GeneratePageOptions,
): Promise<GeneratePageResult> {
  const beam = options.beam ?? 24;
  const maxCandidates = options.maxCandidates ?? 80;
  const variantCount = options.variantCount ?? 4;
  const rng = createRng(options.seed);
  const warnings: string[] = [];

  const sections = groupSections(chapter.blocks);
  const runningHeader = chapter.blocks.find((b) => b.role === 'runningHeader');
  const folio = chapter.blocks.find((b) => b.role === 'folio');
  const footnotes = chapter.blocks.filter((b) => b.role === 'footnote' && b.text?.trim());

  const hasHeading = sections.some((s) => s.blocks.some((b) => b.role === 'heading' && b.text));
  const hasBody = sections.some((s) => s.blocks.some((b) => b.role === 'body' && b.text));
  const hasImage = chapter.blocks.some((b) => b.role === 'image');

  if (!hasHeading || !hasBody || !hasImage) {
    return {
      versions: [],
      warnings: ['Нужны заголовок, основной текст и хотя бы одно изображение'],
    };
  }

  const grids = design.gridCandidates.filter((g) => g.columns >= 2 && g.rows >= 4);
  const scored: Array<{ page: PageLayout; score: ScoreBreakdown }> = [];
  let attempts = 0;

  const patternOrder = shuffleInPlace([...PATTERNS], rng);
  const gridOrder = shuffleInPlace([...grids], rng);

  for (const grid of gridOrder) {
    const geometry = buildGridGeometry(design, grid, 'single');
    for (const pattern of patternOrder) {
      if (attempts >= maxCandidates) break;
      attempts += 1;
      const page = await tryBuildSequentialPage({
        design,
        geometry,
        pattern,
        sections,
        runningHeader,
        folio,
        footnotes,
        assets,
        measurer: options.measurer,
        pageIndex: scored.length,
      });
      if (!page) continue;
      const report = validatePageLayout(page, geometry.contentBox);
      if (!report.ok) continue;
      const score = scorePageLayout(page, geometry.contentBox, {
        rejectedSignatures: options.rejectedSignatures,
      });
      scored.push({ page, score });
      if (scored.length >= beam) break;
    }
    if (scored.length >= beam || attempts >= maxCandidates) break;
  }

  scored.sort((a, b) => b.score.total - a.score.total);
  const diversified = diversify(scored, variantCount);
  if (diversified.length < 2) {
    warnings.push('Валидных различных вариантов меньше двух');
  }

  return {
    versions: diversified.map((item, index) => ({
      id: createId('ver'),
      seed: options.seed + index,
      designSystemRevision: 'swiss-editorial-v1',
      pages: [item.page],
      spreads: [{ id: createId('spr'), singlePageId: item.page.id, kind: 'editorial' as const }],
      score: item.score,
      createdAt: new Date().toISOString(),
      label: `Вариант ${index + 1}`,
    })),
    warnings,
  };
}

function groupSections(blocks: ContentBlock[]): SectionBundle[] {
  const map = new Map<string, SectionBundle>();
  const order: string[] = [];
  let looseOrder = 0;

  for (const block of blocks) {
    if (
      block.role === 'runningHeader' ||
      block.role === 'folio' ||
      block.role === 'footnote'
    ) {
      continue;
    }
    const id = block.sectionId ?? `__loose_${looseOrder}`;
    if (!block.sectionId) looseOrder += 1;
    if (!map.has(id)) {
      map.set(id, {
        id,
        title: block.sectionTitle ?? (block.sectionId ? 'Блок' : 'Материалы'),
        blocks: [],
      });
      order.push(id);
    }
    map.get(id)!.blocks.push(block);
  }

  // Сливаем «голые» фото без секции в первый текстовый блок, если он есть
  const bundles = order.map((id) => map.get(id)!);
  const textBundles = bundles.filter((b) =>
    b.blocks.some((x) => x.role === 'heading' || x.role === 'body'),
  );
  const imageOnly = bundles.filter(
    (b) =>
      !b.blocks.some((x) => x.role === 'heading' || x.role === 'body') &&
      b.blocks.some((x) => x.role === 'image'),
  );
  if (textBundles.length && imageOnly.length) {
    for (const imgBundle of imageOnly) {
      textBundles[0].blocks.push(...imgBundle.blocks);
    }
    return textBundles;
  }
  return bundles.filter(
    (b) =>
      b.blocks.some((x) => x.role === 'heading' || x.role === 'body') ||
      b.blocks.some((x) => x.role === 'image'),
  );
}

async function tryBuildSequentialPage(input: {
  design: DesignSystem;
  geometry: GridGeometry;
  pattern: Pattern;
  sections: SectionBundle[];
  runningHeader?: ContentBlock;
  folio?: ContentBlock;
  footnotes: ContentBlock[];
  assets: Asset[];
  measurer: TextMeasurer;
  pageIndex: number;
}): Promise<PageLayout | null> {
  const { design, geometry, pattern } = input;
  const pageId = createId('page');
  const blocks: LayoutBlock[] = [];
  const warnings: string[] = [];
  const box = geometry.contentBox;
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!bodyStyle || !captionStyle || !design.typeStyles.heading) return null;

  let workTop = box.y;
  let workBottom = box.y + box.h;

  if (input.runningHeader?.text) {
    const style = design.typeStyles.runningHeader ?? captionStyle;
    const placed = await placeTextBlock({
      content: input.runningHeader,
      styleId: 'runningHeader',
      style,
      rect: { x: box.x, y: workTop, w: box.w, h: style.lineHeight * 1.5 },
      pageId,
      measurer: input.measurer,
      blocks,
    });
    if (placed) workTop = placed.y + placed.h + 6;
  }

  if (input.folio?.text) {
    const style = design.typeStyles.folio ?? captionStyle;
    const h = style.lineHeight * 1.2;
    const placed = await placeTextBlock({
      content: input.folio,
      styleId: 'folio',
      style,
      rect: { x: box.x, y: workBottom - h, w: box.w, h },
      pageId,
      measurer: input.measurer,
      blocks,
    });
    if (placed) workBottom = placed.y - 6;
  }

  if (input.footnotes.length) {
    const style = design.typeStyles.footnote ?? captionStyle;
    const joined = input.footnotes.map((f) => f.text ?? '').filter(Boolean).join('\n');
    const first = input.footnotes[0];
    const estH = Math.min(workBottom - workTop, style.lineHeight * Math.min(6, input.footnotes.length + 1));
    if (estH >= style.lineHeight && first) {
      const placed = await placeTextBlock({
        content: { ...first, text: joined },
        styleId: 'footnote',
        style,
        rect: { x: box.x, y: workBottom - estH, w: box.w, h: estH },
        pageId,
        measurer: input.measurer,
        blocks,
      });
      if (placed) workBottom = placed.y - 8;
    }
  }

  if (workBottom - workTop < bodyStyle.lineHeight * 8) return null;

  let cursorY = workTop;
  let firstImagePlaced = false;

  for (const section of input.sections) {
    if (cursorY + bodyStyle.lineHeight * 4 > workBottom) {
      warnings.push(`Блок «${section.title}» не поместился на полосе`);
      break;
    }

    const heading = section.blocks.find((b) => b.role === 'heading');
    const kicker = section.blocks.find((b) => b.role === 'kicker');
    const subheading = section.blocks.find((b) => b.role === 'subheading');
    const lead = section.blocks.find((b) => b.role === 'lead');
    const body = section.blocks.find((b) => b.role === 'body');
    const images = section.blocks.filter((b) => b.role === 'image');
    const captions = section.blocks.filter((b) => b.role === 'caption');
    const facts = section.blocks.filter((b) => b.role === 'fact' && b.text?.trim());
    const quotes = section.blocks.filter((b) => b.role === 'quote' && b.text?.trim());
    const credits = section.blocks.filter((b) => b.role === 'credit' && b.text?.trim());

    const stack: Array<{ block?: ContentBlock; styleId: string }> = [
      { block: kicker, styleId: 'kicker' },
      { block: heading, styleId: 'heading' },
      { block: subheading, styleId: 'subheading' },
      { block: lead, styleId: 'lead' },
    ];

    for (const { block, styleId } of stack) {
      if (!block?.text) continue;
      const style = design.typeStyles[styleId] ?? bodyStyle;
      const available = workBottom - cursorY;
      if (available < style.lineHeight) break;
      const placed = await placeTextBlock({
        content: block,
        styleId,
        style,
        rect: { x: box.x, y: cursorY, w: box.w, h: available },
        pageId,
        measurer: input.measurer,
        blocks,
        sectionId: section.id,
      });
      if (placed) cursorY = placed.y + placed.h + 4;
    }

    const imageBlock = images[0];
    let imageRect: Rect | null = null;
    const placeImage = imageBlock && (!firstImagePlaced || images.length > 0);

    if (placeImage && imageBlock) {
      const side = firstImagePlaced ? 'none' : pattern.imageSide;
      const remainingH = workBottom - cursorY;
      if (side === 'top' && remainingH > 120) {
        imageRect = { x: box.x, y: cursorY, w: box.w, h: Math.min(remainingH * 0.4, 220) };
        cursorY = imageRect.y + imageRect.h + 8;
      } else if ((side === 'right' || side === 'left') && remainingH > 100) {
        const imgW = box.w * 0.48;
        const imgH = Math.min(remainingH * 0.55, 260);
        imageRect = {
          x: side === 'right' ? box.x + box.w - imgW : box.x,
          y: cursorY,
          w: imgW,
          h: imgH,
        };
      } else if (remainingH > 100) {
        // none / fallback: image below heading stack, half width right
        const imgW = box.w * 0.45;
        const imgH = Math.min(remainingH * 0.4, 180);
        imageRect = { x: box.x + box.w - imgW, y: cursorY, w: imgW, h: imgH };
      }

      if (imageRect) {
        const asset = input.assets.find(
          (a) => a.id === imageBlock.assetId || a.id === imageBlock.id,
        );
        let frame = imageRect;
        const caption = captions.find((c) => c.linkedTo === imageBlock.id);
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
        if (captionRect && caption?.text) {
          await placeTextBlock({
            content: caption,
            styleId: 'caption',
            style: captionStyle,
            rect: captionRect,
            pageId,
            measurer: input.measurer,
            blocks,
            sectionId: section.id,
          });
        }
        const credit = credits[0];
        if (credit?.text) {
          const style = design.typeStyles.credit ?? captionStyle;
          const y = (captionRect ? captionRect.y + captionRect.h : frame.y + frame.h) + 2;
          if (y + style.lineHeight < workBottom) {
            await placeTextBlock({
              content: credit,
              styleId: 'credit',
              style,
              rect: { x: frame.x, y, w: frame.w, h: style.lineHeight * 1.4 },
              pageId,
              measurer: input.measurer,
              blocks,
              sectionId: section.id,
            });
          }
        }
        firstImagePlaced = true;
        imageRect = {
          x: frame.x,
          y: frame.y,
          w: frame.w,
          h:
            (captionRect ? captionRect.y + captionRect.h : frame.y + frame.h) -
            frame.y +
            4,
        };
      }
    }

    if (body?.text) {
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
      if (bodyRect.h >= bodyStyle.lineHeight * 3 && bodyRect.w >= 80) {
        const extras = [...facts.slice(0, 2), ...quotes.slice(0, 2)];
        let usable = { ...bodyRect };
        if (extras.length && bodyRect.h > bodyStyle.lineHeight * 6) {
          usable = { ...bodyRect, h: bodyRect.h - Math.min(80, bodyRect.h * 0.25) };
        }
        const [start, end] = await fitTextRange(
          body.text,
          usable.w,
          bodyStyle,
          usable.h,
          input.measurer,
        );
        if (end > start) {
          if (end < body.text.length) {
            warnings.push(`Часть текста блока «${section.title}» не поместилась`);
          }
          const measured = await input.measurer([
            {
              id: 'body',
              text: body.text.slice(start, end),
              width: usable.w,
              style: bodyStyle,
            },
          ]);
          const placedBody: Rect = {
            ...usable,
            h: Math.min(usable.h, measured[0].height),
          };
          blocks.push({
            id: createId('lb'),
            contentId: body.id,
            pageId,
            rect: placedBody,
            styleId: 'body',
            textRange: [start, end],
            sectionId: section.id,
          });
          cursorY = Math.max(
            cursorY,
            placedBody.y + placedBody.h + 8,
            imageRect ? imageRect.y + imageRect.h + 8 : 0,
          );

          for (const extra of extras) {
            const styleId = extra.role === 'quote' ? 'quote' : 'fact';
            const style = design.typeStyles[styleId] ?? bodyStyle;
            const maxH = Math.min(style.lineHeight * 4, workBottom - cursorY);
            if (maxH < style.lineHeight) {
              warnings.push(`Не хватило места для ${styleId} в «${section.title}»`);
              continue;
            }
            const placed = await placeTextBlock({
              content: extra,
              styleId,
              style,
              rect: { x: box.x, y: cursorY, w: box.w * 0.85, h: maxH },
              pageId,
              measurer: input.measurer,
              blocks,
              sectionId: section.id,
            });
            if (placed) cursorY = placed.y + placed.h + 8;
          }
        }
      }
    } else if (imageRect) {
      cursorY = Math.max(cursorY, imageRect.y + imageRect.h + 8);
    }

    cursorY += SECTION_GAP;
  }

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
    warnings,
  };
}

async function placeTextBlock(args: {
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

function avoidRect(
  body: Rect,
  image: Rect,
): Rect | null {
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
