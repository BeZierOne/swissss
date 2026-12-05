import type { DesignSystem } from '../core/schema';
import { resolveModularGrid } from '../core/modular-grid';
import { createDefaultTypeStyles } from '../core/roles';
import { A4_HEIGHT_PT, A4_WIDTH_PT } from '../core/units';
import { defaultBlueprintId, getBlueprint, blueprintsForFormat } from './modular-grids';

/** Строгий швейцарский редакционный пресет для A4 (модульная сетка Бокмана). */
export function createSwissEditorialDesign(): DesignSystem {
  const baseline = 14;
  const blueprint =
    getBlueprint(defaultBlueprintId('a4-portrait')) ?? blueprintsForFormat('a4-portrait')[0]!;
  const resolved = resolveModularGrid({
    pageWidth: A4_WIDTH_PT,
    pageHeight: A4_HEIGHT_PT,
    blueprint,
    baseline,
  });
  const candidates = blueprintsForFormat('a4-portrait')
    .slice(0, 8)
    .map((bp) => {
      try {
        return resolveModularGrid({
          pageWidth: A4_WIDTH_PT,
          pageHeight: A4_HEIGHT_PT,
          blueprint: bp,
          baseline,
        }).spec;
      } catch {
        return null;
      }
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  return {
    page: {
      width: A4_WIDTH_PT,
      height: A4_HEIGHT_PT,
      facingPages: false,
    },
    margins: resolved.margins,
    gridCandidates: candidates.length ? candidates : [resolved.spec],
    baseline: resolved.baseline,
    typeStyles: createDefaultTypeStyles(),
    colors: {
      paper: '#F7F5F2',
      text: '#161616',
      heading: '#161616',
      accent: '#2B2B2B',
    },
    rules: {
      minBodySize: 9,
      maxBodySize: 11,
      targetCharsPerLine: { min: 45, max: 75 },
      allowBleedForPageTypes: ['poster'],
      maxPosterSpreadsInARow: 1,
      minWidowLines: 2,
      minOrphanLines: 2,
      minBlockLinesBeforeBreak: 3,
    },
    pageTypes: ['editorial', 'photo-led', 'chapter-opener', 'poster'],
  };
}
