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
import { buildGridGeometry, spanRect, type GridGeometry } from './grid';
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
  headingCols: [number, number];
  headingRows: [number, number];
  imageCols: [number, number];
  imageRows: [number, number];
  bodyCols: [number, number];
  bodyRows: [number, number];
  captionUnderImage: boolean;
}

const PATTERNS: Pattern[] = [
  {
    id: 'photo-right',
    headingCols: [0, 2],
    headingRows: [0, 1],
    imageCols: [2, 4],
    imageRows: [0, 3],
    bodyCols: [0, 2],
    bodyRows: [1, 4],
    captionUnderImage: true,
  },
  {
    id: 'photo-left',
    headingCols: [2, 4],
    headingRows: [0, 1],
    imageCols: [0, 2],
    imageRows: [0, 3],
    bodyCols: [2, 4],
    bodyRows: [1, 4],
    captionUnderImage: true,
  },
  {
    id: 'photo-top',
    headingCols: [0, 4],
    headingRows: [0, 1],
    imageCols: [0, 4],
    imageRows: [1, 3],
    bodyCols: [0, 4],
    bodyRows: [3, 4],
    captionUnderImage: true,
  },
  {
    id: 'text-led',
    headingCols: [0, 4],
    headingRows: [0, 1],
    imageCols: [2, 4],
    imageRows: [2, 4],
    bodyCols: [0, 2],
    bodyRows: [1, 4],
    captionUnderImage: true,
  },
  {
    id: 'asymmetric',
    headingCols: [0, 3],
    headingRows: [0, 1],
    imageCols: [3, 4],
    imageRows: [0, 2],
    bodyCols: [0, 3],
    bodyRows: [1, 4],
    captionUnderImage: true,
  },
];

export async function generateEditorialVariants(
  design: DesignSystem,
  chapter: Chapter,
  assets: Asset[],
  options: GeneratePageOptions,
): Promise<GeneratePageResult> {
  const beam = options.beam ?? 24;
  const maxCandidates = options.maxCandidates ?? 120;
  const variantCount = options.variantCount ?? 4;
  const rng = createRng(options.seed);
  const warnings: string[] = [];

  const heading = chapter.blocks.find((b) => b.role === 'heading');
  const kicker = chapter.blocks.find((b) => b.role === 'kicker');
  const subheading = chapter.blocks.find((b) => b.role === 'subheading');
  const lead = chapter.blocks.find((b) => b.role === 'lead');
  const body = chapter.blocks.find((b) => b.role === 'body') ?? mergeBody(chapter.blocks);
  const images = chapter.blocks.filter((b) => b.role === 'image');
  const captions = chapter.blocks.filter((b) => b.role === 'caption');
  const facts = chapter.blocks.filter((b) => b.role === 'fact' && b.text?.trim());
  const quotes = chapter.blocks.filter((b) => b.role === 'quote' && b.text?.trim());
  const footnotes = chapter.blocks.filter((b) => b.role === 'footnote' && b.text?.trim());
  const credits = chapter.blocks.filter((b) => b.role === 'credit' && b.text?.trim());
  const runningHeader = chapter.blocks.find((b) => b.role === 'runningHeader');
  const folio = chapter.blocks.find((b) => b.role === 'folio');

  if (!heading?.text || !body?.text || images.length === 0) {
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
      const adapted = adaptPattern(pattern, geometry.spec.columns, geometry.spec.rows);
      if (!adapted) continue;

      for (const imageBlock of images.slice(0, 3)) {
        if (attempts >= maxCandidates) break;
        attempts += 1;
        const page = await tryBuildPage({
          design,
          geometry,
          pattern: adapted,
          heading,
          kicker,
          subheading,
          lead,
          body,
          imageBlock,
          caption: captions.find((c) => c.linkedTo === imageBlock.id),
          facts,
          quotes,
          footnotes,
          credits,
          runningHeader,
          folio,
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
      if (scored.length >= beam) break;
    }
    if (scored.length >= beam || attempts >= maxCandidates) break;
  }

  scored.sort((a, b) => b.score.total - a.score.total);
  const diversified = diversify(scored, variantCount);
  if (diversified.length < 2) {
    warnings.push('Валидных различных вариантов меньше двух');
  }

  const versions: LayoutVersion[] = diversified.map((item, index) => ({
    id: createId('ver'),
    seed: options.seed + index,
    designSystemRevision: 'swiss-editorial-v1',
    pages: [item.page],
    spreads: [{ id: createId('spr'), singlePageId: item.page.id }],
    score: item.score,
    createdAt: new Date().toISOString(),
    label: `Вариант ${index + 1}`,
  }));

  return { versions, warnings };
}

function mergeBody(blocks: ContentBlock[]): ContentBlock | undefined {
  const bodies = blocks.filter((b) => b.role === 'body' && b.text);
  if (!bodies.length) return undefined;
  return {
    ...bodies[0],
    text: bodies.map((b) => b.text).join('\n\n'),
  };
}

function adaptPattern(pattern: Pattern, columns: number, rows: number): Pattern | null {
  if (columns < 2 || rows < 3) return null;
  const scaleX = (pair: [number, number]): [number, number] => {
    const start = Math.floor((pair[0] / 4) * columns);
    const end = Math.max(start + 1, Math.ceil((pair[1] / 4) * columns));
    return [start, Math.min(columns, end)];
  };
  const scaleY = (pair: [number, number]): [number, number] => {
    const start = Math.floor((pair[0] / 4) * rows);
    const end = Math.max(start + 1, Math.ceil((pair[1] / 4) * rows));
    return [start, Math.min(rows, end)];
  };
  return {
    ...pattern,
    headingCols: scaleX(pattern.headingCols),
    headingRows: scaleY(pattern.headingRows),
    imageCols: scaleX(pattern.imageCols),
    imageRows: scaleY(pattern.imageRows),
    bodyCols: scaleX(pattern.bodyCols),
    bodyRows: scaleY(pattern.bodyRows),
  };
}

async function tryBuildPage(input: {
  design: DesignSystem;
  geometry: GridGeometry;
  pattern: Pattern;
  heading: ContentBlock;
  kicker?: ContentBlock;
  subheading?: ContentBlock;
  lead?: ContentBlock;
  body: ContentBlock;
  imageBlock: ContentBlock;
  caption?: ContentBlock;
  facts: ContentBlock[];
  quotes: ContentBlock[];
  footnotes: ContentBlock[];
  credits: ContentBlock[];
  runningHeader?: ContentBlock;
  folio?: ContentBlock;
  assets: Asset[];
  measurer: TextMeasurer;
  pageIndex: number;
}): Promise<PageLayout | null> {
  const { design, geometry, pattern } = input;
  const pageId = createId('page');
  const blocks: LayoutBlock[] = [];
  const warnings: string[] = [];
  const box = geometry.contentBox;

  const headingStyle = design.typeStyles.heading;
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!headingStyle || !bodyStyle || !captionStyle) return null;

  let workTop = box.y;
  let workBottom = box.y + box.h;

  // Колонтитул сверху рабочей области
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

  // Folio + сноски снизу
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
      const footnoteBlock: ContentBlock = { ...first, text: joined };
      const placed = await placeTextBlock({
        content: footnoteBlock,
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

  if (workBottom - workTop < bodyStyle.lineHeight * 6) return null;

  const headingRect = spanRect(
    geometry,
    pattern.headingCols[0],
    pattern.headingCols[1],
    pattern.headingRows[0],
    pattern.headingRows[1],
  );
  const headingArea = {
    x: headingRect.x,
    y: Math.max(headingRect.y, workTop),
    w: headingRect.w,
    h: Math.min(headingRect.y + headingRect.h, workBottom) - Math.max(headingRect.y, workTop),
  };
  if (headingArea.h < headingStyle.lineHeight) return null;

  let cursorY = headingArea.y;

  const stackRoles: Array<{ block?: ContentBlock; styleId: string }> = [
    { block: input.kicker, styleId: 'kicker' },
    { block: input.heading, styleId: 'heading' },
    { block: input.subheading, styleId: 'subheading' },
    { block: input.lead, styleId: 'lead' },
  ];

  for (const { block, styleId } of stackRoles) {
    if (!block?.text) continue;
    const style = design.typeStyles[styleId] ?? (styleId === 'heading' ? headingStyle : bodyStyle);
    const available = headingArea.y + headingArea.h - cursorY;
    if (available < style.lineHeight) break;
    const placed = await placeTextBlock({
      content: block,
      styleId,
      style,
      rect: { x: headingArea.x, y: cursorY, w: headingArea.w, h: available },
      pageId,
      measurer: input.measurer,
      blocks,
    });
    if (placed) cursorY = placed.y + placed.h + 4;
  }

  let headingStackBottom = cursorY;

  let imageRect = spanRect(
    geometry,
    pattern.imageCols[0],
    pattern.imageCols[1],
    pattern.imageRows[0],
    pattern.imageRows[1],
  );
  imageRect = clampRectToWork(imageRect, workTop, workBottom);
  if (imageRect.h < 40) return null;

  const asset = input.assets.find((a) => a.id === input.imageBlock.assetId || a.id === input.imageBlock.id);
  const crop = fitImageCrop(asset, imageRect);

  let captionRect: Rect | null = null;
  if (input.caption?.text && pattern.captionUnderImage) {
    const capH = captionStyle.lineHeight * 2;
    if (imageRect.h > capH + 24) {
      captionRect = {
        x: imageRect.x,
        y: imageRect.y + imageRect.h - capH,
        w: imageRect.w,
        h: capH,
      };
      imageRect = { ...imageRect, h: imageRect.h - capH - 6 };
    }
  }

  blocks.push({
    id: createId('lb'),
    contentId: input.imageBlock.id,
    pageId,
    rect: imageRect,
    styleId: 'image',
    imageCrop: crop,
  });

  if (captionRect && input.caption?.text) {
    await placeTextBlock({
      content: input.caption,
      styleId: 'caption',
      style: captionStyle,
      rect: captionRect,
      pageId,
      measurer: input.measurer,
      blocks,
    });
  }

  // Кредит под подписью / фото
  const credit = input.credits[0];
  if (credit?.text) {
    const style = design.typeStyles.credit ?? captionStyle;
    const y = (captionRect ? captionRect.y + captionRect.h + 2 : imageRect.y + imageRect.h + 2);
    if (y + style.lineHeight < workBottom) {
      await placeTextBlock({
        content: credit,
        styleId: 'credit',
        style,
        rect: { x: imageRect.x, y, w: imageRect.w, h: style.lineHeight * 1.5 },
        pageId,
        measurer: input.measurer,
        blocks,
      });
    }
  }

  const bodyRect = spanRect(
    geometry,
    pattern.bodyCols[0],
    pattern.bodyCols[1],
    pattern.bodyRows[0],
    pattern.bodyRows[1],
  );
  const occupiedBottom = Math.max(headingStackBottom + 8, bodyRect.y, workTop);
  const adjustedBody = {
    x: bodyRect.x,
    y: Math.max(bodyRect.y, occupiedBottom),
    w: bodyRect.w,
    h: Math.min(bodyRect.y + bodyRect.h, workBottom) - Math.max(bodyRect.y, occupiedBottom),
  };
  if (adjustedBody.h < bodyStyle.lineHeight * 3) return null;

  const safeBody = avoidRect(adjustedBody, imageRect);
  if (!safeBody || safeBody.h < bodyStyle.lineHeight * 3 || safeBody.w < 80) return null;

  // Резервируем место под фактоиды/цитаты внизу колонки текста
  const insetExtras = [...input.facts.slice(0, 2), ...input.quotes.slice(0, 2)];
  let bodyUsable = { ...safeBody };
  if (insetExtras.length) {
    const reserve = Math.min(safeBody.h * 0.28, 90);
    if (safeBody.h - reserve >= bodyStyle.lineHeight * 3) {
      bodyUsable = { ...safeBody, h: safeBody.h - reserve };
    }
  }

  const bodyText = input.body.text ?? '';
  const [start, end] = await fitTextRange(
    bodyText,
    bodyUsable.w,
    bodyStyle,
    bodyUsable.h,
    input.measurer,
  );
  if (end <= start) {
    warnings.push('Текст не поместился в колонку');
    return null;
  }
  if (end < bodyText.length) {
    warnings.push('Часть текста перенесена за пределы полосы (этап 3 — пагинация)');
  }

  const measured = await input.measurer([
    { id: 'body', text: bodyText.slice(start, end), width: bodyUsable.w, style: bodyStyle },
  ]);
  const bodyPlaced: Rect = {
    ...bodyUsable,
    h: Math.min(bodyUsable.h, measured[0].height),
  };
  blocks.push({
    id: createId('lb'),
    contentId: input.body.id,
    pageId,
    rect: bodyPlaced,
    styleId: 'body',
    textRange: [start, end],
  });

  // Фактоиды и цитаты — в свободной зоне колонки под/рядом с текстом
  let extraY = bodyPlaced.y + bodyPlaced.h + 8;
  for (const extra of insetExtras) {
    const styleId = extra.role === 'quote' ? 'quote' : 'fact';
    const style = design.typeStyles[styleId] ?? bodyStyle;
    const maxH = Math.min(style.lineHeight * 4, workBottom - extraY);
    if (maxH < style.lineHeight) {
      warnings.push(`Не хватило места для ${styleId}`);
      continue;
    }
    let rect: Rect = { x: bodyUsable.x, y: extraY, w: bodyUsable.w, h: maxH };
    const avoided = avoidRect(rect, imageRect);
    if (avoided) rect = avoided;
    if (rect.w < 60 || rect.h < style.lineHeight) {
      warnings.push(`Не хватило места для ${styleId}`);
      continue;
    }
    const placed = await placeTextBlock({
      content: extra,
      styleId,
      style,
      rect,
      pageId,
      measurer: input.measurer,
      blocks,
    });
    if (placed) extraY = placed.y + placed.h + 8;
  }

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
  });
  return rect;
}

function clampRectToWork(rect: Rect, workTop: number, workBottom: number): Rect {
  const y = Math.max(rect.y, workTop);
  const bottom = Math.min(rect.y + rect.h, workBottom);
  return { ...rect, y, h: Math.max(0, bottom - y) };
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
    const x = (1 - w) / 2;
    return { x, y: 0, w, h: 1 };
  }
  const h = sourceRatio / targetRatio;
  const y = (1 - h) / 2;
  return { x: 0, y, w: 1, h };
}

function avoidRect(
  body: { x: number; y: number; w: number; h: number },
  image: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } | null {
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
