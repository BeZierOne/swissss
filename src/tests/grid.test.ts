import { describe, expect, it } from 'vitest';
import { buildGridGeometry, containsRect, spanRect, GRID_PRESET_SPECS } from '../core/grid';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';

describe('grid', () => {
  const design = createSwissEditorialDesign();

  it('содержит 12+ пресетов сеток', () => {
    expect(GRID_PRESET_SPECS.length).toBeGreaterThanOrEqual(12);
  });

  it('строит равные колонки по формуле', () => {
    const spec = { id: 't', columns: 4, rows: 4, columnGap: 12, rowGap: 12 };
    const geo = buildGridGeometry(design, spec);
    const widths = geo.columns.map((c) => Number(c.w.toFixed(2)));
    expect(new Set(widths).size).toBe(1);
    expect(geo.cells).toHaveLength(4);
    expect(geo.cells[0]).toHaveLength(4);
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
