import type {
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  PageLayout,
  ValidationIssue,
  ValidationReport,
} from './schema';
import { buildGridGeometry, containsRect, rectsOverlap } from './grid';
import { isModuleSnapped } from './module-placement';

export function validatePageLayout(
  page: PageLayout,
  contentBox: { x: number; y: number; w: number; h: number },
  options?: {
    allowOverlap?: boolean;
    design?: DesignSystem;
    contentBlocks?: ContentBlock[];
    /** Требовать привязку к модулям (мягко — warning, жёстко — error). */
    requireModuleSnap?: boolean | 'error' | 'warning';
  },
): ValidationReport {
  const issues: ValidationIssue[] = [];
  const chrome = new Set(['folio', 'runningHeader', 'footnote']);

  for (const block of page.blocks) {
    if (block.rect.w <= 0 || block.rect.h <= 0) {
      issues.push({
        severity: 'error',
        code: 'NON_POSITIVE_RECT',
        message: `Блок ${block.id} имеет неположительный размер`,
        pageId: page.id,
        blockId: block.id,
      });
    }
    if (!containsRect(contentBox, block.rect)) {
      issues.push({
        severity: 'error',
        code: 'OUTSIDE_CONTENT',
        message: `Блок ${block.id} выходит за рабочую область`,
        pageId: page.id,
        blockId: block.id,
      });
    }
    if (block.textRange) {
      const [start, end] = block.textRange;
      if (start < 0 || end < start) {
        issues.push({
          severity: 'error',
          code: 'BAD_TEXT_RANGE',
          message: `Некорректный textRange у ${block.id}`,
          pageId: page.id,
          blockId: block.id,
        });
      }
    }
  }

  if (!options?.allowOverlap) {
    forEachOverlap(page.blocks, (a, b) => {
      issues.push({
        severity: 'error',
        code: 'OVERLAP',
        message: `Пересечение блоков ${a.id} и ${b.id}`,
        pageId: page.id,
        blockId: a.id,
      });
    });
  }

  // Подписи у своих фото
  if (options?.contentBlocks) {
    const byId = new Map(options.contentBlocks.map((b) => [b.id, b]));
    for (const block of page.blocks) {
      if (block.styleId !== 'caption') continue;
      const content = byId.get(block.contentId);
      if (!content?.linkedTo) continue;
      const imageLayout = page.blocks.find(
        (b) => b.contentId === content.linkedTo && b.styleId === 'image',
      );
      if (!imageLayout) {
        issues.push({
          severity: 'warning',
          code: 'CAPTION_ORPHAN',
          message: `Подпись ${block.id} без фото на этой полосе`,
          pageId: page.id,
          blockId: block.id,
        });
        continue;
      }
      if (!captionNearImage(block.rect, imageLayout.rect)) {
        issues.push({
          severity: 'warning',
          code: 'CAPTION_FAR',
          message: `Подпись ${block.id} далеко от своего фото`,
          pageId: page.id,
          blockId: block.id,
        });
      }
    }
  }

  // Привязка к модулям
  const snapMode = options?.requireModuleSnap;
  if (snapMode && options?.design) {
    const spec =
      options.design.gridCandidates.find((g) => g.id === page.gridId) ??
      options.design.gridCandidates[0];
    if (spec) {
      try {
        const geometry = buildGridGeometry(options.design, spec, page.side);
        const severity = snapMode === 'error' ? 'error' : 'warning';
        for (const block of page.blocks) {
          if (chrome.has(block.styleId ?? '')) continue;
          // Текст может быть усечён по высоте внутри модуля — проверяем X и верх Y
          if (!isModuleSnapped(block.rect, geometry, 2)) {
            issues.push({
              severity,
              code: 'NOT_MODULE_SNAPPED',
              message: `Блок ${block.id} не на границах модулей`,
              pageId: page.id,
              blockId: block.id,
            });
          }
        }
      } catch {
        // сетка неразрешима — пропускаем
      }
    }
  }

  const ok = !issues.some((i) => i.severity === 'error');
  return { ok, issues };
}

function captionNearImage(
  cap: { x: number; y: number; w: number; h: number },
  img: { x: number; y: number; w: number; h: number },
  slack = 20,
): boolean {
  const below =
    Math.abs(cap.y - (img.y + img.h)) <= slack &&
    !(cap.x + cap.w < img.x - slack || cap.x > img.x + img.w + slack);
  const beside =
    (Math.abs(cap.x - (img.x + img.w)) <= slack ||
      Math.abs(img.x - (cap.x + cap.w)) <= slack) &&
    !(cap.y + cap.h < img.y - slack || cap.y > img.y + img.h + slack);
  return below || beside;
}

function forEachOverlap(blocks: LayoutBlock[], fn: (a: LayoutBlock, b: LayoutBlock) => void): void {
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      if (rectsOverlap(blocks[i].rect, blocks[j].rect)) fn(blocks[i], blocks[j]);
    }
  }
}
