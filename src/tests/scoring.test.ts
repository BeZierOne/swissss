import { describe, expect, it } from 'vitest';
import type { PageLayout } from '../core/schema';
import { scorePageLayout, layoutDistance } from '../core/scoring';

function page(id: string, xShift = 0): PageLayout {
  return {
    id,
    pageType: 'editorial',
    pageIndex: 0,
    side: 'single',
    gridId: 'g',
    warnings: [],
    blocks: [
      {
        id: 'h',
        contentId: 'c1',
        pageId: id,
        rect: { x: 50 + xShift, y: 50, w: 200, h: 40 },
        styleId: 'heading',
      },
      {
        id: 'b',
        contentId: 'c2',
        pageId: id,
        rect: { x: 50 + xShift, y: 120, w: 200, h: 200 },
        styleId: 'body',
      },
      {
        id: 'i',
        contentId: 'c3',
        pageId: id,
        rect: { x: 280 + xShift, y: 50, w: 200, h: 270 },
        styleId: 'image',
        imageCrop: { x: 0, y: 0, w: 1, h: 1 },
      },
    ],
  };
}

describe('scoring', () => {
  it('возвращает разложение 0..1', () => {
    const score = scorePageLayout(page('p1'), { x: 40, y: 40, w: 500, h: 700 });
    expect(score.total).toBeGreaterThan(0);
    expect(score.total).toBeLessThanOrEqual(1);
    expect(score.hierarchy).toBeGreaterThan(0.5);
  });

  it('считает расстояние между геометриями', () => {
    const d = layoutDistance(page('a'), page('b', 80));
    expect(d).toBeGreaterThan(0);
  });
});
