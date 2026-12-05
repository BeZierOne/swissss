import { describe, expect, it } from 'vitest';
import {
  assignSelectionTextsToDraft,
  createEmptyStripDraft,
  materialsToStripDraft,
  stripDraftToMaterials,
  summarizeStripDraft,
} from '../core/strip-draft';
import type { ImportedMaterial } from '../core/schema';

describe('strip-draft', () => {
  it('конвертирует черновик в материалы с ролями и подписями', () => {
    const draft = {
      heading: 'Заголовок полосы',
      subheading: 'Короткий подзаголовок',
      body: 'Основной текст абзаца для вёрстки.',
      photos: [
        {
          id: 'img1',
          name: 'plate.png',
          width: 800,
          height: 600,
          sourceRef: 'file:plate.png',
          caption: 'Подпись к фото',
        },
      ],
    };
    const { materials, assets } = stripDraftToMaterials(draft);
    expect(assets).toHaveLength(1);
    expect(materials.filter((m) => m.kind === 'text')).toHaveLength(3);
    const heading = materials.find((m) => m.kind === 'text' && m.roleHint === 'heading');
    expect(heading && heading.kind === 'text' ? heading.text : undefined).toBe('Заголовок полосы');
    const image = materials.find((m) => m.kind === 'image');
    expect(image && image.kind === 'image' ? image.caption : undefined).toBe('Подпись к фото');
    expect(summarizeStripDraft(draft).ready).toBe(true);
  });

  it('восстанавливает черновик из материалов', () => {
    const materials: ImportedMaterial[] = [
      { kind: 'text', id: 't1', name: 'Заголовок', text: 'H', roleHint: 'heading' },
      { kind: 'text', id: 't2', name: 'Подзаголовок', text: 'S', roleHint: 'subheading' },
      { kind: 'text', id: 't3', name: 'Текст', text: 'Body', roleHint: 'body' },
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
    expect(draft.heading).toBe('H');
    expect(draft.subheading).toBe('S');
    expect(draft.body).toBe('Body');
    expect(draft.photos[0]?.caption).toBe('Cap');
  });

  it('берёт тексты из выделения в нужное поле', () => {
    const base = createEmptyStripDraft();
    const withHeading = assignSelectionTextsToDraft(base, ['Короткий'], 'heading');
    expect(withHeading.heading).toBe('Короткий');
    const withBody = assignSelectionTextsToDraft(withHeading, ['Длинный текст'], 'body');
    expect(withBody.body).toBe('Длинный текст');
  });

  it('не готов без фото или заголовка', () => {
    expect(summarizeStripDraft(createEmptyStripDraft()).ready).toBe(false);
    expect(
      summarizeStripDraft({
        heading: 'H',
        subheading: '',
        body: 'B',
        photos: [],
      }).ready,
    ).toBe(false);
  });
});
