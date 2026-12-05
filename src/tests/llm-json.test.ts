import { describe, expect, it } from 'vitest';
import { extractJsonObject, parseJsonWithSchema } from '@core/llm/json';
import {
  ContentCheckResultSchema,
  LayoutCritiqueResultSchema,
  MarkupResultSchema,
} from '@core/llm/schemas';

describe('llm json parse', () => {
  it('парсит чистый JSON', () => {
    const value = extractJsonObject('{"sections":[{"title":"A"}]}');
    expect(value).toEqual({ sections: [{ title: 'A' }] });
  });

  it('парсит fence ```json', () => {
    const raw = 'Вот ответ:\n```json\n{"score":0.5,"summary":"ok","issues":[]}\n```\n';
    const parsed = parseJsonWithSchema(raw, LayoutCritiqueResultSchema);
    expect(parsed.score).toBe(0.5);
    expect(parsed.summary).toBe('ok');
  });

  it('достаёт объект из окружающего текста', () => {
    const raw = 'Преамбула {"issues":[{"severity":"info","code":"x","message":"y"}],"summary":"s"} хвост';
    const parsed = parseJsonWithSchema(raw, ContentCheckResultSchema);
    expect(parsed.issues).toHaveLength(1);
    expect(parsed.issues[0].code).toBe('x');
  });

  it('валидирует markup schema', () => {
    const parsed = parseJsonWithSchema(
      JSON.stringify({
        sections: [
          {
            title: 'Блок',
            heading: 'Заголовок',
            body: 'Текст',
            facts: ['1'],
            quotes: [],
          },
        ],
      }),
      MarkupResultSchema,
    );
    expect(parsed.sections[0].heading).toBe('Заголовок');
  });

  it('отклоняет пустой ответ', () => {
    expect(() => extractJsonObject('   ')).toThrow(/Пустой/);
  });

  it('отклоняет невалидный markup', () => {
    expect(() => parseJsonWithSchema('{"sections":[]}', MarkupResultSchema)).toThrow();
  });
});
