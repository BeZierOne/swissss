/**
 * Размещение блоков строго по модульной сетке:
 * границы = границы модулей, высота текста кратна baseline где возможно.
 */

import type {
  Asset,
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  Rect,
  TypeStyle,
} from './schema';
import { createId } from './schema';
import {
  buildGridGeometry,
  spanRect,
  snapToBaseline,
  type GridGeometry,
} from './grid';
import {
  resolveTemplateRegions,
  type CompositionTemplate,
  type ResolvedModuleRegion,
} from './composition-templates';
import type { TextMeasurer } from './typography';
import { fitTextRangeWithBreakRules, type BreakRules } from './pagination';

export interface BodyCursor {
  block: ContentBlock;
  offset: number;
}

export interface PlaceEditorialInput {
  design: DesignSystem;
  geometry: GridGeometry;
  template: CompositionTemplate;
  sectionId: string;
  blocks: ContentBlock[];
  assets: Asset[];
  measurer: TextMeasurer;
  pageId: string;
  bodyCursor: BodyCursor | null;
  includeSectionHead: boolean;
  /** id изображений для этой полосы (порядок = порядок image-регионов). */
  imageIds: string[];
  breakRules: BreakRules;
  /** Резерв сверху/снизу уже вычтен из work — передаём абсолютные Y. */
  workTop: number;
  workBottom: number;
}

export interface PlaceEditorialResult {
  layoutBlocks: LayoutBlock[];
  remainingBody: BodyCursor | null;
  warnings: string[];
  placedImageIds: string[];
  templateId: string;
}

/** Находит ряд, чья верхняя граница ближайшая к y (не выше workBottom). */
export function rowIndexAtY(geometry: GridGeometry, y: number, prefer: 'ceil' | 'floor' = 'ceil'): number {
  const { rows } = geometry;
  if (!rows.length) return 0;
  if (prefer === 'ceil') {
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].y + 0.5 >= y) return i;
    }
    return rows.length - 1;
  }
  let best = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].y <= y + 0.5) best = i;
  }
  return best;
}

/** Первый ряд, чей низ ≤ y (для нижней границы рабочей области). */
export function rowEndAtY(geometry: GridGeometry, y: number): number {
  const { rows } = geometry;
  if (!rows.length) return 0;
  for (let i = rows.length; i >= 1; i--) {
    const bottom = rows[i - 1].y + rows[i - 1].h;
    if (bottom <= y + 0.5) return i;
  }
  return 1;
}

/** Проверка: прямоугольник совпадает с диапазоном модулей (с допуском). */
export function isModuleSnapped(
  rect: Rect,
  geometry: GridGeometry,
  epsilon = 1.5,
): boolean {
  const { columns, rows, spec } = geometry;
  for (let c0 = 0; c0 < spec.columns; c0++) {
    for (let c1 = c0 + 1; c1 <= spec.columns; c1++) {
      for (let r0 = 0; r0 < spec.rows; r0++) {
        for (let r1 = r0 + 1; r1 <= spec.rows; r1++) {
          const span = spanRect(geometry, c0, c1, r0, r1);
          if (
            Math.abs(span.x - rect.x) <= epsilon &&
            Math.abs(span.y - rect.y) <= epsilon &&
            Math.abs(span.w - rect.w) <= epsilon &&
            Math.abs(span.h - rect.h) <= epsilon
          ) {
            return true;
          }
        }
      }
    }
  }
  // Также: ширина = сумма колонок, x на границе колонки; высота может быть
  // усечена по baseline внутри модуля — тогда проверяем только X-привязку.
  const onCol =
    columns.some((c) => Math.abs(c.x - rect.x) <= epsilon) &&
    columns.some((c) => Math.abs(c.x + c.w - (rect.x + rect.w)) <= epsilon);
  const onRowTop = rows.some((r) => Math.abs(r.y - rect.y) <= epsilon);
  return onCol && onRowTop;
}

/** Оценка символов в строке при данной ширине (эвристика). */
export function estimateCharsPerLine(width: number, style: TypeStyle): number {
  const avgCharWidth = style.size * 0.52;
  return Math.max(1, Math.floor(width / avgCharWidth));
}

export function fitImageCrop(
  asset: Asset | undefined,
  frame: { w: number; h: number },
  focal?: { x: number; y: number },
): { x: number; y: number; w: number; h: number } {
  if (!asset) return { x: 0, y: 0, w: 1, h: 1 };
  const targetRatio = frame.w / Math.max(1e-6, frame.h);
  const sourceRatio = asset.width / Math.max(1e-6, asset.height);
  const fx = focal?.x ?? 0.5;
  const fy = focal?.y ?? 0.5;
  if (sourceRatio > targetRatio) {
    const w = targetRatio / sourceRatio;
    const x = Math.max(0, Math.min(1 - w, fx - w / 2));
    return { x, y: 0, w, h: 1 };
  }
  const h = sourceRatio / targetRatio;
  const y = Math.max(0, Math.min(1 - h, fy - h / 2));
  return { x: 0, y, w: 1, h };
}

/**
 * Подгоняет число рядов изображения под пропорции кадра,
 * сохраняя colSpan и не выходя за maxRowEnd.
 */
export function adjustImageRowsForAspect(
  geometry: GridGeometry,
  colStart: number,
  colEnd: number,
  rowStart: number,
  maxRowEnd: number,
  asset: Asset | undefined,
): number {
  if (!asset || maxRowEnd <= rowStart + 1) return Math.max(rowStart + 1, maxRowEnd);
  const width = spanRect(geometry, colStart, colEnd, rowStart, rowStart + 1).w;
  const targetH = width * (asset.height / Math.max(1, asset.width));
  let bestEnd = rowStart + 1;
  let bestDiff = Infinity;
  for (let end = rowStart + 1; end <= maxRowEnd; end++) {
    const h = spanRect(geometry, colStart, colEnd, rowStart, end).h;
    const diff = Math.abs(h - targetH);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestEnd = end;
    }
  }
  return bestEnd;
}

async function placeTextInRect(args: {
  content: ContentBlock;
  styleId: string;
  style: TypeStyle;
  rect: Rect;
  pageId: string;
  measurer: TextMeasurer;
  layoutBlocks: LayoutBlock[];
  sectionId?: string;
  /** Усечь высоту по измерению, но оставить x/y/w на модуле; h — по baseline. */
  snapHeightToBaseline?: number;
}): Promise<Rect | null> {
  const text = args.content.text ?? '';
  if (!text.trim()) return null;
  const measure = await args.measurer([
    { id: args.styleId, text, width: args.rect.w, style: args.style },
  ]);
  let height = Math.min(
    args.rect.h,
    Math.max(args.style.lineHeight, measure[0]?.height ?? args.style.lineHeight),
  );
  if (args.snapHeightToBaseline && args.snapHeightToBaseline > 0) {
    const lines = Math.max(1, Math.ceil(height / args.snapHeightToBaseline));
    height = Math.min(args.rect.h, lines * args.snapHeightToBaseline);
  }
  const rect = { ...args.rect, h: height };
  args.layoutBlocks.push({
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

function regionRect(geometry: GridGeometry, region: ResolvedModuleRegion): Rect {
  return spanRect(
    geometry,
    region.colStart,
    region.colEnd,
    region.rowStart,
    region.rowEnd,
  );
}

/**
 * Размещает контент секции по шаблону на модульной сетке.
 */
export async function placeEditorialOnTemplate(
  input: PlaceEditorialInput,
): Promise<PlaceEditorialResult> {
  const { design, geometry, template, measurer, pageId, breakRules } = input;
  const layoutBlocks: LayoutBlock[] = [];
  const warnings: string[] = [];
  const placedImageIds: string[] = [];
  const bodyStyle = design.typeStyles.body;
  const captionStyle = design.typeStyles.caption;
  const baseline = design.baseline.step;

  if (!bodyStyle || !captionStyle) {
    return {
      layoutBlocks: [],
      remainingBody: input.bodyCursor,
      warnings: ['Нет стилей body/caption'],
      placedImageIds: [],
      templateId: template.id,
    };
  }

  const workRowStart = rowIndexAtY(geometry, input.workTop, 'ceil');
  const workRowEnd = rowEndAtY(geometry, input.workBottom);
  if (workRowEnd <= workRowStart + 1) {
    return {
      layoutBlocks: [],
      remainingBody: input.bodyCursor,
      warnings: ['Слишком мало рядов в рабочей области'],
      placedImageIds: [],
      templateId: template.id,
    };
  }

  let regions = resolveTemplateRegions(
    template,
    geometry.spec.columns,
    workRowStart,
    workRowEnd,
  );

  // Подгонка image под аспект; подпись — сразу под кадром в тех же колонках
  {
    const adjusted = regions.map((region) => {
      if (region.role !== 'image') return region;
      const imageId = input.imageIds[region.roleIndex];
      if (!imageId) return region;
      const imageBlock = input.blocks.find((b) => b.id === imageId);
      const asset = input.assets.find(
        (a) => a.id === imageBlock?.assetId || a.id === imageId,
      );
      const captionBelow = regions.find(
        (r) => r.role === 'caption' && r.roleIndex === region.roleIndex,
      );
      const maxEnd = captionBelow
        ? Math.max(region.rowStart + 1, Math.min(region.rowEnd, captionBelow.rowEnd - 1))
        : region.rowEnd;
      if (!region.fitAspect) return region;
      const newEnd = adjustImageRowsForAspect(
        geometry,
        region.colStart,
        region.colEnd,
        region.rowStart,
        maxEnd,
        asset,
      );
      return { ...region, rowEnd: newEnd };
    });

    regions = adjusted.map((region) => {
      if (region.role !== 'caption') return region;
      const image = adjusted.find(
        (r) => r.role === 'image' && r.roleIndex === region.roleIndex,
      );
      if (!image) return region;
      const capStart = image.rowEnd;
      if (capStart >= geometry.spec.rows) return region;
      const capEnd = Math.min(geometry.spec.rows, capStart + Math.max(1, region.rowEnd - region.rowStart));
      return {
        ...region,
        colStart: image.colStart,
        colEnd: image.colEnd,
        rowStart: capStart,
        rowEnd: capEnd,
      };
    });
  }

  const heading =
    input.includeSectionHead
      ? input.blocks.find((b) => b.role === 'heading' && b.text?.trim())
      : undefined;
  const kicker = input.includeSectionHead
    ? input.blocks.find((b) => b.role === 'kicker' && b.text?.trim())
    : undefined;
  const subheading = input.includeSectionHead
    ? input.blocks.find((b) => b.role === 'subheading' && b.text?.trim())
    : undefined;
  const lead = input.includeSectionHead
    ? input.blocks.find((b) => b.role === 'lead' && b.text?.trim())
    : undefined;
  const facts = input.includeSectionHead
    ? input.blocks.filter((b) => b.role === 'fact' && b.text?.trim())
    : [];
  const quotes = input.includeSectionHead
    ? input.blocks.filter((b) => b.role === 'quote' && b.text?.trim())
    : [];

  // Заголовочный стек в heading-регионах
  for (const region of regions.filter((r) => r.role === 'heading')) {
    const rect = regionRect(geometry, region);
    let y = rect.y;
    const stack: Array<{ block?: ContentBlock; styleId: string }> = [
      { block: kicker, styleId: 'kicker' },
      { block: heading, styleId: 'heading' },
      { block: subheading, styleId: 'subheading' },
      { block: lead, styleId: 'lead' },
    ];
    for (const { block, styleId } of stack) {
      if (!block?.text) continue;
      const style = design.typeStyles[styleId] ?? bodyStyle;
      const available = rect.y + rect.h - y;
      if (available < style.lineHeight) break;
      const placed = await placeTextInRect({
        content: block,
        styleId,
        style,
        rect: { x: rect.x, y, w: rect.w, h: available },
        pageId,
        measurer,
        layoutBlocks,
        sectionId: input.sectionId,
        snapHeightToBaseline: baseline,
      });
      if (placed) y = placed.y + placed.h;
    }
  }

  // Изображения + подписи
  for (const region of regions.filter((r) => r.role === 'image')) {
    const imageId = input.imageIds[region.roleIndex];
    if (!imageId) continue;
    const imageBlock = input.blocks.find((b) => b.id === imageId && b.role === 'image');
    if (!imageBlock) continue;
    const asset = input.assets.find(
      (a) => a.id === imageBlock.assetId || a.id === imageBlock.id,
    );
    const frame = regionRect(geometry, region);
    layoutBlocks.push({
      id: createId('lb'),
      contentId: imageBlock.id,
      pageId,
      rect: frame,
      styleId: 'image',
      imageCrop: fitImageCrop(asset, frame, asset?.focalPoint),
      sectionId: input.sectionId,
    });
    placedImageIds.push(imageBlock.id);

    const captionRegion = regions.find(
      (r) => r.role === 'caption' && r.roleIndex === region.roleIndex,
    );
    const caption = input.blocks.find(
      (c) => c.role === 'caption' && c.linkedTo === imageBlock.id && c.text?.trim(),
    );
    if (captionRegion && caption) {
      const capRect = regionRect(geometry, captionRegion);
      await placeTextInRect({
        content: caption,
        styleId: 'caption',
        style: captionStyle,
        rect: capRect,
        pageId,
        measurer,
        layoutBlocks,
        sectionId: input.sectionId,
        snapHeightToBaseline: baseline,
      });
    } else if (caption && !captionRegion) {
      warnings.push(`Подпись к фото ${imageBlock.id} без модуля — пропущена`);
    }
  }

  // Фактоиды
  const factRegions = regions.filter((r) => r.role === 'fact');
  for (let i = 0; i < factRegions.length; i++) {
    const fact = facts[i];
    if (!fact) break;
    const style = design.typeStyles.fact ?? bodyStyle;
    await placeTextInRect({
      content: fact,
      styleId: 'fact',
      style,
      rect: regionRect(geometry, factRegions[i]),
      pageId,
      measurer,
      layoutBlocks,
      sectionId: input.sectionId,
      snapHeightToBaseline: baseline,
    });
  }

  // Цитаты
  const quoteRegions = regions.filter((r) => r.role === 'quote');
  for (let i = 0; i < quoteRegions.length; i++) {
    const quote = quotes[i];
    if (!quote) break;
    const style = design.typeStyles.quote ?? bodyStyle;
    await placeTextInRect({
      content: quote,
      styleId: 'quote',
      style,
      rect: regionRect(geometry, quoteRegions[i]),
      pageId,
      measurer,
      layoutBlocks,
      sectionId: input.sectionId,
      snapHeightToBaseline: baseline,
    });
  }

  // Поток body по колонкам-регионам
  let remainingBody = input.bodyCursor;
  const bodyRegions = regions.filter((r) => r.role === 'body');
  if (remainingBody?.block.text && bodyRegions.length) {
    const fullText = remainingBody.block.text;
    let offset = remainingBody.offset;
    for (let ci = 0; ci < bodyRegions.length; ci++) {
      const region = bodyRegions[ci];
      const col = regionRect(geometry, region);
      // Стартовать текст с baseline внутри модуля
      const y = snapToBaseline(col.y, baseline, design.baseline.offset);
      const top = Math.max(col.y, y);
      const h = col.y + col.h - top;
      if (h < bodyStyle.lineHeight * breakRules.minBlockLinesBeforeBreak) continue;
      const remaining = fullText.slice(offset);
      if (!remaining) break;
      const fitted = await fitTextRangeWithBreakRules(
        remaining,
        col.w,
        bodyStyle,
        h,
        measurer,
        ci < bodyRegions.length - 1
          ? { ...breakRules, minOrphanLines: 1, minWidowLines: 1 }
          : breakRules,
      );
      if (fitted.deferred || fitted.range[1] <= fitted.range[0]) break;
      const absStart = offset + fitted.range[0];
      const absEnd = offset + fitted.range[1];
      const measured = await measurer([
        {
          id: `body${ci}`,
          text: fullText.slice(absStart, absEnd),
          width: col.w,
          style: bodyStyle,
        },
      ]);
      let placedH = Math.min(h, measured[0].height);
      if (baseline > 0) {
        placedH = Math.min(h, Math.ceil(placedH / baseline) * baseline);
      }
      layoutBlocks.push({
        id: createId('lb'),
        contentId: remainingBody.block.id,
        pageId,
        rect: { x: col.x, y: top, w: col.w, h: placedH },
        styleId: 'body',
        textRange: [absStart, absEnd],
        sectionId: input.sectionId,
      });
      offset = absEnd;
    }
    remainingBody =
      offset < fullText.length ? { block: remainingBody.block, offset } : null;
  }

  return {
    layoutBlocks,
    remainingBody,
    warnings,
    placedImageIds,
    templateId: template.id,
  };
}

/** Совместимость: геометрия для стороны полосы. */
export function geometryForSide(
  design: DesignSystem,
  gridSpec: DesignSystem['gridCandidates'][number],
  side: 'single' | 'left' | 'right',
): GridGeometry {
  return buildGridGeometry(design, gridSpec, side);
}
