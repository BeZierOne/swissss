import { describe, expect, it } from 'vitest';
import {
  applyStripDesignSettings,
  baselineFromSettings,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  filterGridsByColumns,
  patchRoleMetrics,
  withFormat,
} from '../core/design-settings';
import { GRID_PRESET_SPECS } from '../core/grid';
import { assertGridConvergence, resolveModularGrid } from '../core/modular-grid';
import { HEADING_FONT_ROLES, TEXT_STYLE_ROLES } from '../core/roles';
import { getBlueprint } from '../presets/modular-grids';
import { A4_HEIGHT_PT, A4_WIDTH_PT } from '../core/units';
import { buildGridGeometry, geometryConverges } from '../core/grid';

describe('design-settings', () => {
  it('применяет формат, цвета, развороты и два шрифта ко всем ролям', () => {
    const design = applyStripDesignSettings({
      ...DEFAULT_STRIP_DESIGN_SETTINGS,
      facingPages: true,
      allowPosterSpreads: false,
      colors: {
        paper: '#FFFFFF',
        text: '#111111',
        heading: '#AA0000',
        accent: '#0000AA',
      },
      headingFont: { family: 'Inter', style: 'Bold' },
      bodyFont: { family: 'Roboto', style: 'Regular' },
    });
    expect(design.page.width).toBeCloseTo(A4_WIDTH_PT, 2);
    expect(design.page.height).toBeCloseTo(A4_HEIGHT_PT, 2);
    expect(design.page.facingPages).toBe(true);
    expect(design.rules.maxPosterSpreadsInARow).toBe(0);
    expect(design.colors.paper).toBe('#FFFFFF');
    expect(design.colors.heading).toBe('#AA0000');
    for (const role of HEADING_FONT_ROLES) {
      expect(design.typeStyles[role].family).toBe('Inter');
    }
    expect(design.typeStyles.body.family).toBe('Roboto');
    expect(design.typeStyles.caption.family).toBe('Roboto');
    for (const role of TEXT_STYLE_ROLES) {
      expect(design.typeStyles[role].size).toBeGreaterThan(0);
    }
  });

  it('фильтрует сетки по числу колонок', () => {
    const fours = filterGridsByColumns(GRID_PRESET_SPECS, 4);
    expect(fours.length).toBeGreaterThan(0);
    expect(fours.every((g) => g.columns === 4)).toBe(true);
  });

  it('строит модульную сетку из пресета; baseline от интерлиньяжа; сходимость', () => {
    const settings = {
      ...DEFAULT_STRIP_DESIGN_SETTINGS,
      density: 'normal' as const,
      gridPresetId: 'a4-2x4-text',
    };
    const design = applyStripDesignSettings(settings);
    expect(design.baseline.step).toBe(baselineFromSettings(settings));
    expect(design.margins.bottom).toBeGreaterThanOrEqual(design.margins.top - 0.5);

    const bp = getBlueprint(settings.gridPresetId)!;
    const resolved = resolveModularGrid({
      pageWidth: design.page.width,
      pageHeight: design.page.height,
      blueprint: bp,
      baseline: design.baseline.step,
    });
    expect(assertGridConvergence(resolved).ok).toBe(true);
    const geo = buildGridGeometry(design, design.gridCandidates[0], 'single');
    expect(geometryConverges(geo)).toBe(true);
  });

  it('по умолчанию Авто и при смене формата остаётся Авто', () => {
    expect(DEFAULT_STRIP_DESIGN_SETTINGS.gridPresetId).toBe('auto');
    const design = applyStripDesignSettings(DEFAULT_STRIP_DESIGN_SETTINGS);
    expect(design.gridCandidates.length).toBeGreaterThanOrEqual(4);

    const patched = patchRoleMetrics(DEFAULT_STRIP_DESIGN_SETTINGS, 'fact', { size: 20 });
    expect(patched.metrics.fact.size).toBe(20);

    const sq = withFormat(DEFAULT_STRIP_DESIGN_SETTINGS, 'square');
    expect(sq.format).toBe('square');
    expect(sq.gridPresetId).toBe('auto');
  });

  it('воздушная плотность увеличивает baseline относительно плотной', () => {
    const airy = baselineFromSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'airy' });
    const dense = baselineFromSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'dense' });
    expect(airy).toBeGreaterThan(dense);
  });
});
