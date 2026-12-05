import type {
  Asset,
  Chapter,
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  LayoutVersion,
  PageLayout,
  ScoreBreakdown,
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
  const subheading = chapter.blocks.find((b) => b.role === 'subheading');
  const body = chapter.blocks.find((b) => b.role === 'body') ?? mergeBody(chapter.blocks);
  const images = chapter.blocks.filter((b) => b.role === 'image');
  const captions = chapter.blocks.filter((b) => b.role === 'caption');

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
    if (geometry.spec.columns < 4) {
      // Масштабируем паттерны 4-колоночные на фактическую сетку
    }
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
          subheading,
          body,
          imageBlock,
          caption: captions.find((c) => c.linkedTo === imageBlock.id),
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
  subheading?: ContentBlock;
  body: ContentBlock;
  imageBlock: ContentBlock;
  caption?: ContentBlock;
  assets: Asset[];
  measurer: TextMeasurer;
  pageIndex: number;
}): Promise<PageLayout | null> {
  const { design, geometry, pattern } = input;
  const pageId = createId('page');
  const blocks: LayoutBlock[] = [];
  const warnings: string[] = [];

  const headingStyle = design.typeStyles.heading;
  const subheadingStyle = design.typeStyles.subheading ?? design.typeStyles.body;
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  if (!headingStyle || !bodyStyle || !captionStyle) return null;

  const headingRect = spanRect(
    geometry,
    pattern.headingCols[0],
    pattern.headingCols[1],
    pattern.headingRows[0],
    pattern.headingRows[1],
  );
  const headingText = input.heading.text ?? '';
  const headingMeasure = await input.measurer([
    { id: 'h', text: headingText, width: headingRect.w, style: headingStyle },
  ]);
  const headingHeight = Math.min(
    headingRect.h,
    Math.max(headingStyle.lineHeight, headingMeasure[0].height),
  );
  blocks.push({
    id: createId('lb'),
    contentId: input.heading.id,
    pageId,
    rect: { ...headingRect, h: headingHeight },
    styleId: 'heading',
    textRange: [0, headingText.length],
  });

  let headingStackBottom = headingRect.y + headingHeight;
  if (input.subheading?.text && subheadingStyle) {
    const gap = 4;
    const subText = input.subheading.text;
    const availableH = Math.max(0, headingRect.y + headingRect.h - headingStackBottom - gap);
    if (availableH >= subheadingStyle.lineHeight) {
      const subMeasure = await input.measurer([
        { id: 'sub', text: subText, width: headingRect.w, style: subheadingStyle },
      ]);
      const subH = Math.min(availableH, Math.max(subheadingStyle.lineHeight, subMeasure[0].height));
      blocks.push({
        id: createId('lb'),
        contentId: input.subheading.id,
        pageId,
        rect: {
          x: headingRect.x,
          y: headingStackBottom + gap,
          w: headingRect.w,
          h: subH,
        },
        styleId: 'subheading',
        textRange: [0, subText.length],
      });
      headingStackBottom += gap + subH;
    }
  }

  let imageRect = spanRect(
    geometry,
    pattern.imageCols[0],
    pattern.imageCols[1],
    pattern.imageRows[0],
    pattern.imageRows[1],
  );

  const asset = input.assets.find((a) => a.id === input.imageBlock.assetId || a.id === input.imageBlock.id);
  const crop = fitImageCrop(asset, imageRect);

  let captionRect: { x: number; y: number; w: number; h: number } | null = null;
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
    blocks.push({
      id: createId('lb'),
      contentId: input.caption.id,
      pageId,
      rect: captionRect,
      styleId: 'caption',
      textRange: [0, input.caption.text.length],
    });
  }

  const bodyRect = spanRect(
    geometry,
    pattern.bodyCols[0],
    pattern.bodyCols[1],
    pattern.bodyRows[0],
    pattern.bodyRows[1],
  );
  // Урезаем body, если пересекается с уже занятыми блоками по Y в той же зоне — упрощённо сдвигаем вниз от заголовка
  const occupiedBottom = Math.max(headingStackBottom + 8, bodyRect.y);
  const adjustedBody = {
    x: bodyRect.x,
    y: Math.max(bodyRect.y, occupiedBottom),
    w: bodyRect.w,
    h: bodyRect.y + bodyRect.h - Math.max(bodyRect.y, occupiedBottom),
  };
  if (adjustedBody.h < bodyStyle.lineHeight * 3) return null;

  // Избегаем пересечения с фото: если колонны пересекаются, сужаем текст
  const safeBody = avoidRect(adjustedBody, imageRect);
  if (!safeBody || safeBody.h < bodyStyle.lineHeight * 3 || safeBody.w < 80) return null;

  const bodyText = input.body.text ?? '';
  const [start, end] = await fitTextRange(
    bodyText,
    safeBody.w,
    bodyStyle,
    safeBody.h,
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
    { id: 'body', text: bodyText.slice(start, end), width: safeBody.w, style: bodyStyle },
  ]);
  blocks.push({
    id: createId('lb'),
    contentId: input.body.id,
    pageId,
    rect: { ...safeBody, h: Math.min(safeBody.h, measured[0].height) },
    styleId: 'body',
    textRange: [start, end],
  });

  // Финальная проверка пересечений с небольшим поджатием caption/body уже сделана validate снаружи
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

  // Оставляем часть слева от фото
  if (image.x > body.x + 40) {
    return { x: body.x, y: body.y, w: image.x - body.x - 8, h: body.h };
  }
  // Или справа
  const rightX = image.x + image.w + 8;
  if (rightX < body.x + body.w - 40) {
    return { x: rightX, y: body.y, w: body.x + body.w - rightX, h: body.h };
  }
  // Или под фото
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
    // также отсекаем идентичные сигнатуры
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
