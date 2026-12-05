import type { LayoutBlock, PageLayout, ValidationIssue, ValidationReport } from './schema';
import { containsRect, rectsOverlap } from './grid';

export function validatePageLayout(
  page: PageLayout,
  contentBox: { x: number; y: number; w: number; h: number },
  options?: { allowOverlap?: boolean },
): ValidationReport {
  const issues: ValidationIssue[] = [];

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

  const ok = !issues.some((i) => i.severity === 'error');
  return { ok, issues };
}

function forEachOverlap(blocks: LayoutBlock[], fn: (a: LayoutBlock, b: LayoutBlock) => void): void {
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      if (rectsOverlap(blocks[i].rect, blocks[j].rect)) fn(blocks[i], blocks[j]);
    }
  }
}
