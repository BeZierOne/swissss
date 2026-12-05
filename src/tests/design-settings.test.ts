import { describe, expect, it } from 'vitest';
import {
  applyStripDesignSettings,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  filterGridsByColumns,
  patchRoleStyle,
} from '../core/design-settings';
import { GRID_PRESET_SPECS } from '../core/grid';
import { TEXT_STYLE_ROLES } from '../core/roles';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from '../core/units';

describe('design-settings', () => {
  it('применяет формат A4 и стили всех ролей', () => {
    const design = applyStripDesignSettings(DEFAULT_STRIP_DESIGN_SETTINGS);
    expect(design.page.width).toBeCloseTo(A4_WIDTH_PT, 2);
    expect(design.page.height).toBeCloseTo(A4_HEIGHT_PT, 2);
    for (const role of TEXT_STYLE_ROLES) {
      expect(design.typeStyles[role]).toBeTruthy();
      expect(design.typeStyles[role].family).toBeTruthy();
      expect(design.typeStyles[role].size).toBeGreaterThan(0);
    }
    expect(design.typeStyles.heading.size).toBe(22);
    expect(design.typeStyles.quote.style.toLowerCase()).toContain('italic');
  });

  it('фильтрует сетки по числу колонок', () => {
    const fours = filterGridsByColumns(GRID_PRESET_SPECS, 4);
    expect(fours.length).toBeGreaterThan(0);
    expect(fours.every((g) => g.columns === 4)).toBe(true);
  });

  it('увеличивает поля при воздушной плотности и патчит стиль роли', () => {
    const normal = applyStripDesignSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'normal' });
    const airy = applyStripDesignSettings({ ...DEFAULT_STRIP_DESIGN_SETTINGS, density: 'airy' });
    expect(airy.margins.top).toBeGreaterThan(normal.margins.top);
    expect(normal.margins.top).toBeCloseTo(mmToPt(19), 1);

    const patched = patchRoleStyle(DEFAULT_STRIP_DESIGN_SETTINGS, 'fact', {
      family: 'Inter',
      size: 20,
    });
    expect(patched.styles.fact.family).toBe('Inter');
    expect(patched.styles.fact.size).toBe(20);
  });
});
