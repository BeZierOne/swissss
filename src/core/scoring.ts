import type { DesignSystem, LayoutBlock, PageLayout, ScoreBreakdown, TypeStyle } from './schema';
import { buildGridGeometry, containsRect, rectsOverlap, type GridGeometry } from './grid';
import { estimateCharsPerLine, isModuleSnapped } from './module-placement';

const WEIGHTS = {
  referenceFit: 0.25,
  hierarchy: 0.25,
  imageIntegrity: 0.15,
  balance: 0.15,
  rhythm: 0.15,
  novelty: 0.05,
} as const;

export interface ScoreOptions {
  rejectedSignatures?: string[];
  expectedPhotoShare?: number;
  design?: DesignSystem;
  geometry?: GridGeometry;
}

export function scorePageLayout(
  page: PageLayout,
  contentBox: { x: number; y: number; w: number; h: number },
  options?: ScoreOptions,
): ScoreBreakdown {
  const blocks = page.blocks.filter(
    (b) => b.styleId !== 'folio' && b.styleId !== 'runningHeader' && b.styleId !== 'footnote',
  );
  const softOverlapPenalty = countSoftOverlaps(page.blocks);
  const outside = page.blocks.filter((b) => !containsRect(contentBox, b.rect)).length;

  const geometry =
    options?.geometry ??
    (options?.design
      ? buildGeometrySafe(options.design, page)
      : undefined);

  // --- referenceFit: модульность + выход за поля + пересечения ---
  let moduleScore = 0.7;
  if (geometry && blocks.length) {
    const snapped = blocks.filter((b) => isModuleSnapped(b.rect, geometry)).length;
    moduleScore = snapped / blocks.length;
  }
  const unexpectedVoidPenalty = scoreUnexpectedVoids(blocks, contentBox);
  const referenceFit = clamp01(
    1 -
      outside * 0.25 -
      softOverlapPenalty * 0.2 -
      (1 - moduleScore) * 0.35 -
      unexpectedVoidPenalty * 0.2,
  );

  // --- hierarchy: роли, мера строки, близость заголовка к тексту, контраст ---
  const hasHeading = blocks.some((b) => b.styleId === 'heading');
  const hasBody = blocks.some((b) => b.styleId === 'body');
  const measureScore = scoreMeasure(blocks, options?.design);
  const headingProximity = scoreHeadingProximity(blocks);
  const scaleContrast = scoreScaleContrast(options?.design);
  const hierarchy = clamp01(
    (hasHeading ? 0.25 : 0.08) +
      (hasBody ? 0.25 : 0.1) +
      measureScore * 0.25 +
      headingProximity * 0.15 +
      scaleContrast * 0.1,
  );

  // --- imageIntegrity: кроп + подписи у своих фото ---
  const images = blocks.filter((b) => b.styleId === 'image' || b.imageCrop);
  const captions = blocks.filter((b) => b.styleId === 'caption');
  let imageIntegrity = 0.8;
  if (images.length) {
    const cropScore =
      images.reduce((acc, block) => {
        const crop = block.imageCrop;
        if (!crop) return acc + 0.7;
        return acc + clamp01(crop.w * crop.h);
      }, 0) / images.length;
    const captionLink = scoreCaptionLinkage(images, captions, page, options?.design);
    const hangingCaptions = scoreHangingCaptions(images, captions);
    imageIntegrity = clamp01(cropScore * 0.55 + captionLink * 0.3 + hangingCaptions * 0.15);
  }

  // --- balance: центр масс + равные колонки body ---
  const balance = clamp01(
    scoreBalance(blocks, contentBox) * 0.6 + scoreColumnEquality(blocks) * 0.4,
  );

  // --- rhythm: заполненность + воздух по краям + выравнивание по осям ---
  const filled =
    blocks.reduce((acc, b) => acc + b.rect.w * b.rect.h, 0) /
    Math.max(1, contentBox.w * contentBox.h);
  const fillTarget = options?.expectedPhotoShare ?? 0.42;
  const fillScore = clamp01(1 - Math.abs(filled - fillTarget) * 1.4);
  const edgeAir = scoreEdgeAir(blocks, contentBox);
  const axisAlign = scoreAxisAlignment(blocks);
  const rhythm = clamp01(fillScore * 0.35 + edgeAir * 0.35 + axisAlign * 0.3);

  const signature = geometrySignature(page);
  const novelty = options?.rejectedSignatures?.includes(signature)
    ? 0.15
    : clamp01(0.5 + (1 - filled) * 0.25 + axisAlign * 0.2);

  const total =
    referenceFit * WEIGHTS.referenceFit +
    hierarchy * WEIGHTS.hierarchy +
    imageIntegrity * WEIGHTS.imageIntegrity +
    balance * WEIGHTS.balance +
    rhythm * WEIGHTS.rhythm +
    novelty * WEIGHTS.novelty;

  return {
    referenceFit,
    hierarchy,
    imageIntegrity,
    balance,
    rhythm,
    novelty,
    total: clamp01(total),
  };
}

function buildGeometrySafe(design: DesignSystem, page: PageLayout): GridGeometry | undefined {
  const spec = design.gridCandidates.find((g) => g.id === page.gridId) ?? design.gridCandidates[0];
  if (!spec) return undefined;
  try {
    return buildGridGeometry(design, spec, page.side);
  } catch {
    return undefined;
  }
}

/** Штраф за большие пустоты между блоками в центре (не у края). */
function scoreUnexpectedVoids(
  blocks: LayoutBlock[],
  box: { x: number; y: number; w: number; h: number },
): number {
  if (blocks.length < 2) return 0;
  const sorted = [...blocks].sort((a, b) => a.rect.y - b.rect.y);
  let gapPenalty = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    const gap = next.rect.y - (prev.rect.y + prev.rect.h);
    if (gap > box.h * 0.18) {
      // Большой зазор в середине полосы — подозрительно, если не air-шаблон
      const midY = prev.rect.y + prev.rect.h + gap / 2;
      const inMiddle = midY > box.y + box.h * 0.2 && midY < box.y + box.h * 0.75;
      if (inMiddle) gapPenalty += 0.25;
    }
  }
  return clamp01(gapPenalty);
}

function scoreMeasure(blocks: LayoutBlock[], design?: DesignSystem): number {
  const bodyStyle = design?.typeStyles.body;
  const target = design?.rules.targetCharsPerLine ?? { min: 45, max: 75 };
  const bodies = blocks.filter((b) => b.styleId === 'body');
  if (!bodies.length || !bodyStyle) return 0.55;
  let score = 0;
  for (const b of bodies) {
    const cpl = estimateCharsPerLine(b.rect.w, bodyStyle);
    if (cpl >= target.min && cpl <= target.max) score += 1;
    else if (cpl >= target.min - 10 && cpl <= target.max + 15) score += 0.55;
    else score += 0.15;
  }
  return score / bodies.length;
}

function scoreHeadingProximity(blocks: LayoutBlock[]): number {
  const heading = blocks.find((b) => b.styleId === 'heading');
  const body = blocks.find((b) => b.styleId === 'body');
  if (!heading || !body) return hasEither(heading, body) ? 0.4 : 0.5;
  const gap = Math.max(0, body.rect.y - (heading.rect.y + heading.rect.h));
  // Близко — хорошо; далеко (> 120pt) — штраф
  if (gap < 8) return 1;
  if (gap < 40) return 0.85;
  if (gap < 80) return 0.55;
  return 0.25;
}

function hasEither(a: LayoutBlock | undefined, b: LayoutBlock | undefined): boolean {
  return Boolean(a || b);
}

function scoreScaleContrast(design?: DesignSystem): number {
  const heading = design?.typeStyles.heading;
  const body = design?.typeStyles.body;
  if (!heading || !body) return 0.5;
  const ratio = heading.size / body.size;
  if (ratio >= 1.8 && ratio <= 3.2) return 1;
  if (ratio >= 1.4 && ratio <= 4) return 0.7;
  return 0.35;
}

function scoreCaptionLinkage(
  images: LayoutBlock[],
  captions: LayoutBlock[],
  page: PageLayout,
  design?: DesignSystem,
): number {
  if (!images.length) return 1;
  if (!captions.length) return 0.55;
  // Ищем linkedTo через content blocks главы — если design не передан, эвристика по близости
  void design;
  void page;
  let linked = 0;
  for (const img of images) {
    const near = captions.some((c) => captionTouchesImage(c.rect, img.rect));
    if (near) linked += 1;
  }
  return linked / images.length;
}

function captionTouchesImage(
  cap: { x: number; y: number; w: number; h: number },
  img: { x: number; y: number; w: number; h: number },
  slack = 14,
): boolean {
  const below =
    Math.abs(cap.y - (img.y + img.h)) <= slack &&
    !(cap.x + cap.w < img.x - slack || cap.x > img.x + img.w + slack);
  const beside =
    Math.abs(cap.x - (img.x + img.w)) <= slack || Math.abs(img.x - (cap.x + cap.w)) <= slack;
  const shareY = !(cap.y + cap.h < img.y - slack || cap.y > img.y + img.h + slack);
  return below || (beside && shareY);
}

/** Висячая подпись: далеко от фото или без перекрытия по X. */
function scoreHangingCaptions(images: LayoutBlock[], captions: LayoutBlock[]): number {
  if (!captions.length) return 1;
  let ok = 0;
  for (const cap of captions) {
    const near = images.some((img) => captionTouchesImage(cap.rect, img.rect, 24));
    if (near) ok += 1;
  }
  return ok / captions.length;
}

function scoreBalance(blocks: LayoutBlock[], box: { x: number; y: number; w: number; h: number }): number {
  if (!blocks.length) return 0;
  let weightX = 0;
  let weightY = 0;
  let mass = 0;
  for (const b of blocks) {
    const roleWeight = b.styleId === 'image' ? 1.35 : b.styleId === 'heading' ? 1.15 : 1;
    const m = b.rect.w * b.rect.h * roleWeight;
    mass += m;
    weightX += (b.rect.x + b.rect.w / 2) * m;
    weightY += (b.rect.y + b.rect.h / 2) * m;
  }
  const cx = weightX / mass;
  const cy = weightY / mass;
  const idealX = box.x + box.w / 2;
  const idealY = box.y + box.h * 0.48;
  const dx = Math.abs(cx - idealX) / box.w;
  const dy = Math.abs(cy - idealY) / box.h;
  // Лёгкая асимметрия допустима (швейцарский приём) — не штрафуем до 12%
  const softDx = Math.max(0, dx - 0.08);
  const softDy = Math.max(0, dy - 0.08);
  return clamp01(1 - (softDx * 1.4 + softDy));
}

function scoreColumnEquality(blocks: LayoutBlock[]): number {
  const bodies = blocks.filter((b) => b.styleId === 'body');
  if (bodies.length < 2) return 0.75;
  const widths = bodies.map((b) => b.rect.w);
  const heights = bodies.map((b) => b.rect.h);
  const meanW = widths.reduce((a, b) => a + b, 0) / widths.length;
  const meanH = heights.reduce((a, b) => a + b, 0) / heights.length;
  const varW =
    widths.reduce((a, w) => a + Math.abs(w - meanW), 0) / widths.length / Math.max(1, meanW);
  const varH =
    heights.reduce((a, h) => a + Math.abs(h - meanH), 0) / heights.length / Math.max(1, meanH);
  return clamp01(1 - varW * 1.2 - varH * 0.5);
}

function scoreEdgeAir(
  blocks: LayoutBlock[],
  box: { x: number; y: number; w: number; h: number },
): number {
  if (!blocks.length) return 0.5;
  const left = Math.min(...blocks.map((b) => b.rect.x)) - box.x;
  const right = box.x + box.w - Math.max(...blocks.map((b) => b.rect.x + b.rect.w));
  const top = Math.min(...blocks.map((b) => b.rect.y)) - box.y;
  const bottom = box.y + box.h - Math.max(...blocks.map((b) => b.rect.y + b.rect.h));
  // Воздух у краёв рабочей области — хорошо, если ≥ 0 (поля уже снаружи)
  // Штраф, если контент вплотную заполняет всё без «дыхания» внутри
  const marginBreath = clamp01((left + right + top + bottom) / (box.w * 0.15 + box.h * 0.1));
  return clamp01(0.35 + marginBreath * 0.65);
}

function scoreAxisAlignment(blocks: LayoutBlock[]): number {
  if (blocks.length < 2) return 0.6;
  const xs = blocks.map((b) => Math.round(b.rect.x));
  const ys = blocks.map((b) => Math.round(b.rect.y));
  const xRights = blocks.map((b) => Math.round(b.rect.x + b.rect.w));
  const unique = (arr: number[]) => new Set(arr).size;
  // Меньше уникальных осей X/Y — лучше выравнивание
  const axisCount = unique(xs) + unique(ys) + unique(xRights);
  const ideal = Math.min(blocks.length * 1.2, axisCount);
  return clamp01(1.15 - ideal / (blocks.length * 2.2));
}

function countSoftOverlaps(blocks: LayoutBlock[]): number {
  let count = 0;
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      if (rectsOverlap(blocks[i].rect, blocks[j].rect)) count += 1;
    }
  }
  return count;
}

export function geometrySignature(page: PageLayout): string {
  return page.blocks
    .map((b) => {
      const r = b.rect;
      return [
        b.styleId ?? b.contentId,
        Math.round(r.x / 4) * 4,
        Math.round(r.y / 4) * 4,
        Math.round(r.w / 4) * 4,
        Math.round(r.h / 4) * 4,
      ].join(':');
    })
    .sort()
    .join('|');
}

export function layoutDistance(a: PageLayout, b: PageLayout): number {
  const sigA = new Set(geometrySignature(a).split('|'));
  const sigB = new Set(geometrySignature(b).split('|'));
  let shared = 0;
  for (const s of sigA) if (sigB.has(s)) shared += 1;
  const union = new Set([...sigA, ...sigB]).size;
  return 1 - shared / Math.max(1, union);
}

/** Отбрасывает дубликаты по сигнатуре, сохраняя порядок (лучшие первые). */
export function dedupeBySignature<T extends { page: PageLayout; score: ScoreBreakdown }>(
  items: T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const sig = geometrySignature(item.page);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(item);
  }
  return out;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/** Для тестов / отладки: оценка меры строки. */
export function debugCharsPerLine(width: number, style: TypeStyle): number {
  return estimateCharsPerLine(width, style);
}
