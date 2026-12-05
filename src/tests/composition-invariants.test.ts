import { describe, expect, it } from 'vitest';
import { loadSyntheticFixture } from '../core/fixtures';
import {
  applyContentAwareGrids,
  buildProjectFromMaterials,
  composeFirstPageVariants,
} from '../core/project';
import { createHeuristicMeasurer } from '../core/typography';
import { buildGridGeometry, contentBoxForPage, containsRect, rectsOverlap } from '../core/grid';
import { isModuleSnapped } from '../core/module-placement';
import { applyStripDesignSettings, DEFAULT_STRIP_DESIGN_SETTINGS } from '../core/design-settings';

describe('composition invariants', () => {
  it('блоки на модулях, без перекрытий, в полях; подписи у фото', async () => {
    const fixture = loadSyntheticFixture();
    const design = applyStripDesignSettings(DEFAULT_STRIP_DESIGN_SETTINGS);
    let project = buildProjectFromMaterials(fixture.title, fixture.materials, fixture.assets, design);
    project = applyContentAwareGrids(project, { format: 'a4-portrait' });

    const result = await composeFirstPageVariants(project, {
      seed: 42,
      variantCount: 3,
      measurer: createHeuristicMeasurer(),
    });
    expect(result.versions.length).toBeGreaterThanOrEqual(2);

    for (const version of result.versions) {
      const page = version.pages[0];
      expect(page).toBeTruthy();
      const box = contentBoxForPage(result.project.design, page.side);
      const spec =
        result.project.design.gridCandidates.find((g) => g.id === page.gridId) ??
        result.project.design.gridCandidates[0];
      const geometry = buildGridGeometry(result.project.design, spec, page.side);

      const contentBlocks = page.blocks.filter(
        (b) => b.styleId !== 'folio' && b.styleId !== 'runningHeader',
      );

      for (const block of page.blocks) {
        expect(containsRect(box, block.rect)).toBe(true);
      }

      for (let i = 0; i < page.blocks.length; i++) {
        for (let j = i + 1; j < page.blocks.length; j++) {
          expect(rectsOverlap(page.blocks[i].rect, page.blocks[j].rect)).toBe(false);
        }
      }

      // Контентные блоки привязаны к модулям (X + верх Y)
      const snapped = contentBlocks.filter((b) => isModuleSnapped(b.rect, geometry, 2.5));
      expect(snapped.length).toBeGreaterThanOrEqual(Math.ceil(contentBlocks.length * 0.6));

      const images = page.blocks.filter((b) => b.styleId === 'image');
      const captions = page.blocks.filter((b) => b.styleId === 'caption');
      const rowGap = spec.rowGap + 4;
      for (const cap of captions) {
        const near = images.some((img) => {
          const slack = Math.max(28, rowGap + 8);
          const gap = cap.rect.y - (img.rect.y + img.rect.h);
          const below =
            gap >= -2 &&
            gap <= slack &&
            !(
              cap.rect.x + cap.rect.w < img.rect.x - slack ||
              cap.rect.x > img.rect.x + img.rect.w + slack
            );
          const sameCol =
            Math.abs(cap.rect.x - img.rect.x) <= 2 &&
            Math.abs(cap.rect.w - img.rect.w) <= 2 &&
            gap >= -2 &&
            gap <= slack * 2;
          return below || sameCol;
        });
        expect(near).toBe(true);
      }
    }
  });
});
