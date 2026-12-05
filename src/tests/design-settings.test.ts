import { describe, expect, it } from 'vitest';
import {
  applyStripDesignSettings,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  filterGridsByColumns,
  patchRoleMetrics,
} from '../core/design-settings';
import { GRID_PRESET_SPECS } from '../core/grid';
import { HEADING_FONT_ROLES, TEXT_STYLE_ROLES } from '../core/roles';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from '../core/units';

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

  it('увеличивает поля при воздушной плотности и патчит метрики роли', () => {
    const normal = applyStripDesignSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'normal' });
    const airy = applyStripDesignSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'airy' });
    expect(airy.margins.top).toBeGreaterThan(normal.margins.top);
    expect(normal.margins.top).toBeCloseTo(mmToPt(19), 1);

    const patched = patchRoleMetrics(DEFAULT_STRIP_DESIGN_SETTINGS, 'fact', { size: 20 });
    expect(patched.metrics.fact.size).toBe(20);
  });
});
