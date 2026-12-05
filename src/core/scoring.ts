import type { LayoutBlock, PageLayout, ScoreBreakdown } from './schema';
import { containsRect, rectsOverlap } from './grid';

const WEIGHTS = {
  referenceFit: 0.25,
  hierarchy: 0.25,
  imageIntegrity: 0.15,
  balance: 0.15,
  rhythm: 0.15,
  novelty: 0.05,
} as const;

export function scorePageLayout(
  page: PageLayout,
  contentBox: { x: number; y: number; w: number; h: number },
  options?: {
    rejectedSignatures?: string[];
    expectedPhotoShare?: number;
  },
): ScoreBreakdown {
  const blocks = page.blocks;
  const softOverlapPenalty = countSoftOverlaps(blocks);
  const outside = blocks.filter((b) => !containsRect(contentBox, b.rect)).length;

  const referenceFit = clamp01(1 - outside * 0.25 - softOverlapPenalty * 0.2);

  const hasHeading = blocks.some((b) => b.styleId === 'heading');
  const hasBody = blocks.some((b) => b.styleId === 'body');
  const hierarchy = clamp01((hasHeading ? 0.45 : 0.15) + (hasBody ? 0.45 : 0.2) + 0.1);

  const images = blocks.filter((b) => b.imageCrop || b.styleId === 'image');
  const imageIntegrity = images.length
    ? clamp01(
        images.reduce((acc, block) => {
          const crop = block.imageCrop;
          if (!crop) return acc + 0.7;
          const area = crop.w * crop.h;
          return acc + clamp01(area);
        }, 0) / images.length,
      )
    : 0.8;

  const balance = scoreBalance(blocks, contentBox);
  const filled =
    blocks.reduce((acc, b) => acc + b.rect.w * b.rect.h, 0) / Math.max(1, contentBox.w * contentBox.h);
  const rhythm = clamp01(1 - Math.abs(filled - (options?.expectedPhotoShare ?? 0.45)));

  const signature = geometrySignature(page);
  const novelty =
    options?.rejectedSignatures?.includes(signature) ? 0.2 : clamp01(0.55 + filled * 0.3);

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

function scoreBalance(blocks: LayoutBlock[], box: { x: number; y: number; w: number; h: number }): number {
  if (!blocks.length) return 0;
  let weightX = 0;
  let weightY = 0;
  let mass = 0;
  for (const b of blocks) {
    const m = b.rect.w * b.rect.h;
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
  return clamp01(1 - (dx + dy));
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
        Math.round(r.x),
        Math.round(r.y),
        Math.round(r.w),
        Math.round(r.h),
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

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
