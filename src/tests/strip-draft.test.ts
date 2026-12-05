import { describe, expect, it } from 'vitest';
import {
  assignSelectionTextsToDraft,
  createEmptyStripDraft,
  createStripTextItem,
  materialsToStripDraft,
  stripDraftToMaterials,
  summarizeStripDraft,
} from '../core/strip-draft';
import type { ImportedMaterial } from '../core/schema';

describe('strip-draft', () => {
  it('конвертирует полный черновик с ролями и подписями', () => {
    const draft = createEmptyStripDraft();
    draft.kicker = { ...draft.kicker, text: 'Рубрика', enabled: true };
    draft.heading = { ...draft.heading, text: 'Заголовок полосы', enabled: true };
    draft.lead = { ...draft.lead, text: 'Лид абзац', enabled: true };
    draft.body = { ...draft.body, text: 'Основной текст абзаца для вёрстки.', enabled: true };
    draft.facts = [createStripTextItem('fact', 60, '42%')];
    draft.quotes = [createStripTextItem('quote', 70, '«Цитата»')];
    draft.photos = [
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
        order: 100,
      },
    ];

    const { materials, assets } = stripDraftToMaterials(draft);
    expect(assets).toHaveLength(1);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'kicker')).toBe(true);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'lead')).toBe(true);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'fact')).toBe(true);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'quote')).toBe(true);
    expect(materials.some((m) => m.kind === 'text' && m.roleHint === 'credit')).toBe(true);
    const image = materials.find((m) => m.kind === 'image');
    expect(image && image.kind === 'image' ? image.caption : undefined).toBe('Подпись к фото');
    expect(summarizeStripDraft(draft).ready).toBe(true);
  });

  it('восстанавливает черновик из материалов', () => {
    const materials: ImportedMaterial[] = [
      { kind: 'text', id: 't1', name: 'Заголовок', text: 'H', roleHint: 'heading' },
      { kind: 'text', id: 't2', name: 'Подзаголовок', text: 'S', roleHint: 'subheading' },
      { kind: 'text', id: 't3', name: 'Текст', text: 'Body', roleHint: 'body' },
      { kind: 'text', id: 't4', name: 'Факт', text: '9', roleHint: 'fact' },
      {
        kind: 'image',
        id: 'i1',
        name: 'a.png',
        width: 10,
        height: 10,
        sourceRef: 'x',
        caption: 'Cap',
      },
    ];
    const draft = materialsToStripDraft(materials);
    expect(draft.heading.text).toBe('H');
    expect(draft.subheading.text).toBe('S');
    expect(draft.body.text).toBe('Body');
    expect(draft.facts[0]?.text).toBe('9');
    expect(draft.photos[0]?.caption).toBe('Cap');
  });

  it('берёт тексты из выделения в нужное поле', () => {
    const base = createEmptyStripDraft();
    const withHeading = assignSelectionTextsToDraft(base, ['Короткий'], 'heading');
    expect(withHeading.heading.text).toBe('Короткий');
    expect(withHeading.heading.enabled).toBe(true);
    const withBody = assignSelectionTextsToDraft(withHeading, ['Длинный текст'], 'body');
    expect(withBody.body.text).toBe('Длинный текст');
  });

  it('не готов без фото или заголовка; выключенные поля не считаются', () => {
    expect(summarizeStripDraft(createEmptyStripDraft()).ready).toBe(false);
    const draft = createEmptyStripDraft();
    draft.heading = { ...draft.heading, text: 'H', enabled: false };
    draft.body = { ...draft.body, text: 'B', enabled: true };
    draft.photos = [
      {
        id: 'i',
        name: 'n',
        width: 1,
        height: 1,
        sourceRef: 'r',
        caption: '',
        captionEnabled: false,
        credit: '',
        creditEnabled: false,
        enabled: true,
        order: 1,
      },
    ];
    expect(summarizeStripDraft(draft).ready).toBe(false);
  });
});
