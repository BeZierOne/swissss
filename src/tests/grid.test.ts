import { describe, expect, it } from 'vitest';
import {
  buildGridGeometry,
  containsRect,
  geometryConverges,
  spanRect,
  GRID_PRESET_SPECS,
} from '../core/grid';
import {
  assertGridConvergence,
  resolveModularGrid,
  vanDeGraafMargins,
} from '../core/modular-grid';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import {
  blueprintsForFormat,
  MODULAR_GRID_BLUEPRINTS,
} from '../presets/modular-grids';
import { A4_HEIGHT_PT, A4_WIDTH_PT, mmToPt } from '../core/units';

describe('grid', () => {
  const design = createSwissEditorialDesign();

  it('содержит 12+ пресетов сеток (legacy specs)', () => {
    expect(GRID_PRESET_SPECS.length).toBeGreaterThanOrEqual(12);
  });

  it('строит равные колонки по формуле', () => {
    const spec = { id: 't', columns: 4, rows: 4, columnGap: 12, rowGap: 12 };
    const geo = buildGridGeometry(design, spec);
    const widths = geo.columns.map((c) => Number(c.w.toFixed(2)));
    expect(new Set(widths).size).toBe(1);
    expect(geo.cells).toHaveLength(4);
    expect(geo.cells[0]).toHaveLength(4);
    expect(geometryConverges(geo)).toBe(true);
  });

  it('даёт span по модулям внутри contentBox', () => {
    const geo = buildGridGeometry(design, {
      id: 't',
      columns: 4,
      rows: 4,
      columnGap: 12,
      rowGap: 12,
    });
    const rect = spanRect(geo, 0, 2, 1, 3);
    expect(containsRect(geo.contentBox, rect)).toBe(true);
    expect(rect.w).toBeGreaterThan(0);
    expect(rect.h).toBeGreaterThan(0);
  });
});

describe('модульные сетки Бокмана', () => {
  const baseline = 14;
  const a4 = { w: A4_WIDTH_PT, h: A4_HEIGHT_PT };
  const square = { w: mmToPt(210), h: mmToPt(210) };

  it('библиотека: ≥12 для A4 и ≥8 для квадрата', () => {
    expect(blueprintsForFormat('a4-portrait').length).toBeGreaterThanOrEqual(12);
    expect(blueprintsForFormat('square').length).toBeGreaterThanOrEqual(8);
    expect(MODULAR_GRID_BLUEPRINTS.every((b) => b.nameRu && b.descriptionRu)).toBe(true);
  });

  it('каждая A4-сетка сходится: модули+зазоры = рабочая область, высота кратна baseline', () => {
    for (const bp of blueprintsForFormat('a4-portrait')) {
      const resolved = resolveModularGrid({
        pageWidth: a4.w,
        pageHeight: a4.h,
        blueprint: bp,
        baseline,
      });
      const check = assertGridConvergence(resolved);
      expect(check.ok, `${bp.id}: ${check.errors.join('; ')}`).toBe(true);

      const design = {
        ...createSwissEditorialDesign(),
        page: { width: a4.w, height: a4.h, facingPages: false },
        margins: resolved.margins,
        baseline: resolved.baseline,
        gridCandidates: [resolved.spec],
      };
      const geo = buildGridGeometry(design, resolved.spec, 'single');
      expect(geometryConverges(geo), bp.id).toBe(true);
      expect(resolved.moduleHeight % baseline).toBeCloseTo(0, 5);
      expect(resolved.rowGap % baseline).toBeCloseTo(0, 5);
    }
  });

  it('каждая квадратная сетка сходится', () => {
    for (const bp of blueprintsForFormat('square')) {
      const resolved = resolveModularGrid({
        pageWidth: square.w,
        pageHeight: square.h,
        blueprint: bp,
        baseline,
      });
      const check = assertGridConvergence(resolved);
      expect(check.ok, `${bp.id}: ${check.errors.join('; ')}`).toBe(true);
    }
  });

  it('зеркалит поля разворота left/right', () => {
    const bp = blueprintsForFormat('a4-portrait')[0]!;
    const right = resolveModularGrid({
      pageWidth: a4.w,
      pageHeight: a4.h,
      blueprint: bp,
      baseline,
      side: 'right',
    });
    const left = resolveModularGrid({
      pageWidth: a4.w,
      pageHeight: a4.h,
      blueprint: bp,
      baseline,
      side: 'left',
    });
    expect(left.margins.inner).toBeCloseTo(right.margins.inner, 2);
    expect(left.margins.outer).toBeCloseTo(right.margins.outer, 2);
    // content x зеркален
    expect(left.contentBox.x).toBeCloseTo(left.margins.outer, 2);
    expect(right.contentBox.x).toBeCloseTo(right.margins.inner, 2);
  });

  it('Ван де Граф даёт 1/9 и 2/9', () => {
    const m = vanDeGraafMargins(900, 1200);
    expect(m.inner).toBeCloseTo(100);
    expect(m.outer).toBeCloseTo(200);
    expect(m.head).toBeCloseTo(1200 / 9);
    expect(m.tail).toBeCloseTo(2400 / 9);
  });

  it('смена интерлиньяжа меняет высоту модуля пропорционально', () => {
    const bp = blueprintsForFormat('a4-portrait').find((b) => b.id === 'a4-4x6-album')!;
    const a = resolveModularGrid({
      pageWidth: a4.w,
      pageHeight: a4.h,
      blueprint: bp,
      baseline: 12,
    });
    const b = resolveModularGrid({
      pageWidth: a4.w,
      pageHeight: a4.h,
      blueprint: bp,
      baseline: 14,
    });
    expect(a.moduleHeight / 12).toBeCloseTo(Math.round(a.moduleHeight / 12));
    expect(b.moduleHeight / 14).toBeCloseTo(Math.round(b.moduleHeight / 14));
    expect(a.linesPerModule).toBeGreaterThan(0);
    expect(b.baseline.step).toBe(14);
  });
});
