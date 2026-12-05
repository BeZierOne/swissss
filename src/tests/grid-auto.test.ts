import { describe, expect, it } from 'vitest';
import { analyzeContentProfile, rankGridCandidates } from '../core/grid-auto';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from '../core/units';
import type { Asset, Chapter } from '../core/schema';

function chapterFrom(blocks: Chapter['blocks']): Chapter {
  return { id: 'ch1', title: 'Т', blocks };
}

describe('grid-auto', () => {
  it('длинный текст без фото → 2–3 колонки', () => {
    const longBody = 'слово '.repeat(800);
    const chapters = [
      chapterFrom([
        {
          id: 'h',
          role: 'heading',
          text: 'Глава',
          priority: 100,
          chapterId: 'ch1',
          order: 0,
        },
        {
          id: 'b',
          role: 'body',
          text: longBody,
          priority: 50,
          chapterId: 'ch1',
          order: 1,
        },
      ]),
    ];
    const profile = analyzeContentProfile({
      chapters,
      assets: [],
      format: 'a4-portrait',
      bodySize: 10,
      baseline: 14,
    });
    expect(profile.imageCount).toBe(0);
    expect(profile.bodyChars).toBeGreaterThan(1200);

    const ranked = rankGridCandidates(profile, A4_WIDTH_PT, A4_HEIGHT_PT, { limit: 3 });
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].spec.columns).toBeGreaterThanOrEqual(2);
    expect(ranked[0].spec.columns).toBeLessThanOrEqual(3);
  });

  it('много фото → более мелкая сетка (≥4 колонок)', () => {
    const assets: Asset[] = [1, 2, 3, 4].map((i) => ({
      id: `img${i}`,
      kind: 'image' as const,
      name: `p${i}`,
      width: 900,
      height: 1200,
      sourceRef: `p${i}`,
    }));
    const blocks: Chapter['blocks'] = [
      {
        id: 'h',
        role: 'heading',
        text: 'Альбом',
        priority: 100,
        chapterId: 'ch1',
        order: 0,
      },
      {
        id: 'b',
        role: 'body',
        text: 'Короткий текст к фотографиям.',
        priority: 50,
        chapterId: 'ch1',
        order: 1,
      },
      ...assets.map((a, i) => ({
        id: a.id,
        role: 'image' as const,
        assetId: a.id,
        priority: 80,
        chapterId: 'ch1',
        order: 2 + i,
      })),
    ];
    const profile = analyzeContentProfile({
      chapters: [chapterFrom(blocks)],
      assets,
      format: 'a4-portrait',
      bodySize: 10,
      baseline: 14,
    });
    expect(profile.imageCount).toBe(4);

    const ranked = rankGridCandidates(profile, A4_WIDTH_PT, A4_HEIGHT_PT, { limit: 3 });
    expect(ranked[0].spec.columns).toBeGreaterThanOrEqual(4);
  });

  it('квадратный формат ранжирует square-пресеты', () => {
    const profile = analyzeContentProfile({
      chapters: [
        chapterFrom([
          {
            id: 'h',
            role: 'heading',
            text: 'Квадрат',
            priority: 100,
            chapterId: 'ch1',
            order: 0,
          },
          {
            id: 'b',
            role: 'body',
            text: 'Текст для квадратной полосы.'.repeat(20),
            priority: 50,
            chapterId: 'ch1',
            order: 1,
          },
          {
            id: 'img',
            role: 'image',
            assetId: 'a1',
            priority: 80,
            chapterId: 'ch1',
            order: 2,
          },
        ]),
      ],
      assets: [
        {
          id: 'a1',
          kind: 'image',
          name: 'sq',
          width: 1000,
          height: 1000,
          sourceRef: 'sq',
        },
      ],
      format: 'square',
      bodySize: 10,
      baseline: 14,
    });
    const side = mmToPt(210);
    const ranked = rankGridCandidates(profile, side, side, { limit: 4 });
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked.every((r) => r.blueprint.formats.includes('square'))).toBe(true);
  });

  it('разные составы дают разные лучшие сетки', () => {
    const textProfile = analyzeContentProfile({
      chapters: [
        chapterFrom([
          {
            id: 'h',
            role: 'heading',
            text: 'Т',
            priority: 100,
            chapterId: 'ch1',
            order: 0,
          },
          {
            id: 'b',
            role: 'body',
            text: 'абзац '.repeat(600),
            priority: 50,
            chapterId: 'ch1',
            order: 1,
          },
        ]),
      ],
      assets: [],
      format: 'a4-portrait',
      bodySize: 10,
      baseline: 14,
    });
    const photoProfile = analyzeContentProfile({
      chapters: [
        chapterFrom([
          {
            id: 'h',
            role: 'heading',
            text: 'Ф',
            priority: 100,
            chapterId: 'ch1',
            order: 0,
          },
          {
            id: 'b',
            role: 'body',
            text: 'Подпись к альбому.',
            priority: 50,
            chapterId: 'ch1',
            order: 1,
          },
          ...[1, 2, 3].map((i) => ({
            id: `i${i}`,
            role: 'image' as const,
            assetId: `a${i}`,
            priority: 80,
            chapterId: 'ch1',
            order: 1 + i,
          })),
        ]),
      ],
      assets: [1, 2, 3].map((i) => ({
        id: `a${i}`,
        kind: 'image' as const,
        name: `p${i}`,
        width: 1200,
        height: 800,
        sourceRef: `p${i}`,
      })),
      format: 'a4-portrait',
      bodySize: 10,
      baseline: 14,
    });

    const textBest = rankGridCandidates(textProfile, A4_WIDTH_PT, A4_HEIGHT_PT)[0];
    const photoBest = rankGridCandidates(photoProfile, A4_WIDTH_PT, A4_HEIGHT_PT)[0];
    expect(textBest.blueprint.id).not.toBe(photoBest.blueprint.id);
    expect(textBest.spec.columns).toBeLessThanOrEqual(photoBest.spec.columns);
  });
});
