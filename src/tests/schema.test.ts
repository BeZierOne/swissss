import { describe, expect, it } from 'vitest';
import { BookProjectSchema, SCHEMA_VERSION } from '../core/schema';
import { A4_HEIGHT_PT, A4_WIDTH_PT } from '../core/units';

describe('schema', () => {
  it('валидирует минимальный проект', () => {
    const project = BookProjectSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      id: 'book_1',
      title: 'Тест',
      design: {
        page: { width: A4_WIDTH_PT, height: A4_HEIGHT_PT, facingPages: false },
        margins: { top: 48, bottom: 48, inner: 48, outer: 40 },
        gridCandidates: [{ id: 'g4', columns: 4, rows: 4, columnGap: 12, rowGap: 12 }],
        baseline: { step: 12, offset: 0 },
        typeStyles: {
          body: {
            family: 'PT Sans',
            style: 'Regular',
            size: 10,
            lineHeight: 14,
            tracking: 0,
            align: 'left',
          },
        },
        colors: { paper: '#FFFFFF', text: '#111111', heading: '#111111', accent: '#222222' },
        rules: {},
        pageTypes: ['editorial'],
      },
      chapters: [],
      assets: [],
      versions: [],
      locks: [],
    });
    expect(project.schemaVersion).toBe(1);
    expect(project.design.rules.minBodySize).toBe(9);
  });
});
