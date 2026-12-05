import { describe, expect, it } from 'vitest';
import { loadSyntheticFixture } from '../core/fixtures';
import { buildProjectFromMaterials, composeFirstPageVariants } from '../core/project';
import { createHeuristicMeasurer } from '../core/typography';
import { validatePageLayout } from '../core/validation';
import { contentBoxForPage } from '../core/grid';
import { geometrySignature } from '../core/scoring';

describe('candidates / первая полоса', () => {
  it('из синтетической фикстуры даёт ≥2 разных валидных варианта', async () => {
    const fixture = loadSyntheticFixture();
    expect(fixture.charCount).toBeGreaterThanOrEqual(2000);
    expect(fixture.charCount).toBeLessThanOrEqual(3000);
    expect(fixture.assets).toHaveLength(3);

    const project = buildProjectFromMaterials(fixture.title, fixture.materials, fixture.assets);
    const result = await composeFirstPageVariants(project, {
      seed: 77,
      variantCount: 4,
      measurer: createHeuristicMeasurer(),
    });

    expect(result.versions.length).toBeGreaterThanOrEqual(2);

    const signatures = new Set<string>();
    for (const version of result.versions) {
      const page = version.pages[0];
      expect(page).toBeTruthy();
      const box = contentBoxForPage(project.design, page.side);
      const report = validatePageLayout(page, box);
      expect(report.ok).toBe(true);
      signatures.add(geometrySignature(page));
      expect(page.blocks.some((b) => b.styleId === 'heading')).toBe(true);
      expect(page.blocks.some((b) => b.styleId === 'body')).toBe(true);
      expect(page.blocks.some((b) => b.styleId === 'image')).toBe(true);
    }
    expect(signatures.size).toBeGreaterThanOrEqual(2);
  });
});
