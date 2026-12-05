import { describe, expect, it } from 'vitest';
import {
  countChars,
  materialsToChapter,
  parsePlainText,
  summarizeMaterials,
} from '../core/content';
import type { ImportedMaterial } from '../core/schema';

describe('content', () => {
  it('разбирает markdown-заголовок и абзацы', () => {
    const parsed = parsePlainText('# Заголовок\n\nПервый абзац.\n\nВторой абзац.');
    expect(parsed.title).toBe('Заголовок');
    expect(parsed.paragraphs).toEqual(['Первый абзац.', 'Второй абзац.']);
  });

  it('собирает главу из материалов', () => {
    const materials: ImportedMaterial[] = [
      { kind: 'text', id: 't1', name: 'h', text: 'Короткий заголовок', roleHint: 'heading' },
      {
        kind: 'image',
        id: 'i1',
        name: 'photo',
        width: 100,
        height: 80,
        sourceRef: 'x',
        caption: 'Подпись',
      },
      { kind: 'text', id: 't2', name: 'b', text: 'Тело текста длиннее обычного заголовка для роли body.' },
    ];
    const chapter = materialsToChapter(materials, 'ch1', 'Глава');
    expect(chapter.blocks).toHaveLength(4);
    expect(chapter.blocks.filter((b) => b.role === 'caption')[0]?.linkedTo).toBe('i1');
  });

  it('считает сводку', () => {
    const summary = summarizeMaterials([
      { kind: 'text', id: 'a', name: 'a', text: 'абв' },
      { kind: 'image', id: 'b', name: 'b', width: 1, height: 1, sourceRef: 'r', caption: 'гд' },
    ]);
    expect(summary.texts).toBe(1);
    expect(summary.images).toBe(1);
    expect(summary.captions).toBe(1);
    expect(summary.totalChars).toBe(countChars('абв') + countChars('гд'));
  });
});
