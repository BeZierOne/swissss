import type { DesignSystem } from '../core/schema';
import { GRID_PRESET_SPECS } from '../core/grid';
import { A4_HEIGHT_PT, A4_WIDTH_PT } from '../core/units';

/** Строгий швейцарский редакционный пресет для A4. */
export function createSwissEditorialDesign(): DesignSystem {
  return {
    page: {
      width: A4_WIDTH_PT,
      height: A4_HEIGHT_PT,
      facingPages: false,
    },
    margins: {
      top: 54,
      bottom: 60,
      inner: 54,
      outer: 48,
    },
    gridCandidates: GRID_PRESET_SPECS,
    baseline: {
      step: 12,
      offset: 0,
    },
    typeStyles: {
      heading: {
        family: 'PT Sans',
        style: 'Bold',
        size: 22,
        lineHeight: 26,
        tracking: -0.2,
        align: 'left',
      },
      subheading: {
        family: 'PT Sans',
        style: 'Regular',
        size: 12,
        lineHeight: 16,
        tracking: 0,
        align: 'left',
      },
      body: {
        family: 'PT Sans',
        style: 'Regular',
        size: 10,
        lineHeight: 14,
        tracking: 0,
        align: 'justify',
      },
      caption: {
        family: 'PT Sans',
        style: 'Regular',
        size: 8,
        lineHeight: 11,
        tracking: 0.1,
        align: 'left',
      },
    },
    colors: {
      paper: '#F7F5F2',
      text: '#161616',
      accent: '#2B2B2B',
    },
    rules: {
      minBodySize: 9,
      maxBodySize: 11,
      targetCharsPerLine: { min: 45, max: 75 },
      allowBleedForPageTypes: ['poster'],
      maxPosterSpreadsInARow: 1,
    },
    pageTypes: ['editorial', 'photo-led', 'chapter-opener'],
  };
}
