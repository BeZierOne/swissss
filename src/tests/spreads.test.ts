import { describe, expect, it } from 'vitest';
import type { PageLayout } from '../core/schema';
import { assignFacingSides, pairPagesIntoSpreads, pagesOfSpread } from '../core/spreads';

function page(index: number, overrides: Partial<PageLayout> = {}): PageLayout {
  return {
    id: `p${index}`,
    pageType: 'editorial',
    pageIndex: index,
    side: 'single',
    gridId: 'cols-4',
    blocks: [],
    warnings: [],
    chapterTitle: 'Глава',
    folioNumber: index + 1,
    ...overrides,
  };
}

describe('spreads', () => {
  it('без facingPages — одиночные развороты', () => {
    const pages = [page(0), page(1)];
    const spreads = pairPagesIntoSpreads(pages, { facingPages: false });
    expect(spreads).toHaveLength(2);
    expect(spreads[0].singlePageId).toBe('p0');
    expect(spreads[1].singlePageId).toBe('p1');
  });

  it('facingPages + opener справа: первая правая, далее пары', () => {
    const pages = assignFacingSides([page(0), page(1), page(2), page(3)], true, true);
    expect(pages.map((p) => p.side)).toEqual(['right', 'left', 'right', 'left']);
    const spreads = pairPagesIntoSpreads(pages, {
      facingPages: true,
      chapterOpensOnRight: true,
    });
    expect(spreads[0].rightPageId).toBe('p0');
    expect(spreads[0].leftPageId).toBeUndefined();
    expect(spreads[1].leftPageId).toBe('p1');
    expect(spreads[1].rightPageId).toBe('p2');
  });

  it('pagesOfSpread возвращает левую и правую', () => {
    const pages = [page(0), page(1)];
    const spreads = pairPagesIntoSpreads(pages, { facingPages: true, chapterOpensOnRight: false });
    const got = pagesOfSpread(spreads[0], pages);
    expect(got.map((p) => p.id)).toEqual(['p0', 'p1']);
  });
});
