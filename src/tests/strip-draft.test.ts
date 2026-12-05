import { describe, expect, it } from 'vitest';
import {
  createEmptySection,
  createEmptyStripDraft,
  materialsToStripDraft,
  stripDraftToMaterials,
  summarizeStripDraft,
} from '../core/strip-draft';
import type { ImportedMaterial } from '../core/schema';

describe('strip-draft', () => {
  it('конвертирует смысловые блоки с ролями и фото', () => {
    const draft = createEmptyStripDraft();
    const section = draft.sections[0];
    section.title = 'Блок собор';
    section.kicker = 'Рубрика';
    section.kickerEnabled = true;
    section.heading = 'Заголовок полосы';
    section.lead = 'Лид';
    section.leadEnabled = true;
    section.body = 'Основной текст абзаца для вёрстки.';
    section.facts = [{ id: 'f1', text: '42%', enabled: true }];
    section.quotes = [{ id: 'q1', text: '«Цитата»', enabled: true }];
    section.photos = [
      {
        id: 'img1',
        name: 'plate.png',
        width: 800,
        height: 600,
        sourceRef: 'file:plate.png',
        caption: 'Подпись к фото',
        captionEnabled: true,
        credit: 'Фотоархив',
        creditEnabled: true,
        enabled: true,
      },
    ];

    const { materials, assets } = stripDraftToMaterials(draft);
    expect(assets).toHaveLength(1);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'kicker' && m.sectionId)).toBe(
      true,
    );
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'fact')).toBe(true);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'credit')).toBe(true);
    expect(summarizeStripDraft(draft).ready).toBe(true);
    expect(summarizeStripDraft(draft).sections).toBe(1);
  });

  it('поддерживает несколько блоков и порядок', () => {
    const draft = createEmptyStripDraft();
    draft.sections = [
      { ...createEmptySection(10, 'A'), heading: 'H1', body: 'B1', headingEnabled: true, bodyEnabled: true },
      { ...createEmptySection(20, 'B'), heading: 'H2', body: 'B2', headingEnabled: true, bodyEnabled: true },
    ];
    draft.sections[0].photos = [
      {
        id: 'i1',
        name: 'a.png',
        width: 10,
        height: 10,
        sourceRef: 'x',
        caption: '',
        captionEnabled: false,
        credit: '',
        creditEnabled: false,
        enabled: true,
      },
    ];
    const { materials } = stripDraftToMaterials(draft);
    const headings = materials.filter((m) => m.kind === 'text' && m.roleHint === 'heading');
    expect(headings).toHaveLength(2);
    expect(headings[0]?.sectionTitle).toBe('A');
    expect(headings[1]?.sectionTitle).toBe('B');
  });

  it('восстанавливает черновик из материалов', () => {
    const materials: ImportedMaterial[] = [
      {
        kind: 'text',
        id: 't1',
        name: 'Заголовок',
        text: 'H',
        roleHint: 'heading',
        sectionId: 's1',
        sectionTitle: 'Блок 1',
      },
      {
        kind: 'text',
        id: 't2',
        name: 'Текст',
        text: 'Body',
        roleHint: 'body',
        sectionId: 's1',
        sectionTitle: 'Блок 1',
      },
      {
        kind: 'image',
        id: 'i1',
        name: 'a.png',
        width: 10,
        height: 10,
        sourceRef: 'x',
        caption: 'Cap',
        sectionId: 's1',
        sectionTitle: 'Блок 1',
      },
    ];
    const draft = materialsToStripDraft(materials);
    expect(draft.sections[0]?.heading).toBe('H');
    expect(draft.sections[0]?.body).toBe('Body');
    expect(draft.sections[0]?.photos[0]?.caption).toBe('Cap');
  });

  it('не готов без фото или заголовка', () => {
    expect(summarizeStripDraft(createEmptyStripDraft()).ready).toBe(false);
  });
});
