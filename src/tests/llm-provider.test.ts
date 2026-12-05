import { describe, expect, it, vi } from 'vitest';
import {
  createLlmProvider,
  MockLlmProvider,
  GigaChatProvider,
  markupToStripDraft,
  sortVersionsWithLlmHint,
  truncateText,
  DEFAULT_LLM_SETTINGS,
  SessionUsageStore,
  draftToCheckPayload,
} from '@core/llm';
import { createEmptyStripDraft } from '@core/strip-draft';

describe('mock provider', () => {
  it('размечает текст без сети', async () => {
    const provider = new MockLlmProvider();
    const result = await provider.markupContent(
      'Заголовок один\n\nАбзац первый.\n\nЗаголовок два\n\nАбзац второй.',
    );
    expect(result.sections.length).toBeGreaterThanOrEqual(2);
    const draft = markupToStripDraft(result);
    expect(draft.sections[0].heading).toBeTruthy();
  });

  it('проверяет контент и находит lorem', async () => {
    const draft = createEmptyStripDraft();
    draft.sections[0].body = 'Lorem ipsum dolor sit amet';
    draft.sections[0].bodyEnabled = true;
    const result = await new MockLlmProvider().checkContent(draft);
    expect(result.issues.some((i) => i.code === 'placeholder_text')).toBe(true);
  });

  it('критикует раскладку', async () => {
    const result = await new MockLlmProvider().critiqueLayout({
      description: 'Тестовая полоса',
      imageBase64: 'data:image/png;base64,aaaa',
    });
    expect(result.score).toBeGreaterThan(0);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});

describe('createLlmProvider', () => {
  it('выбирает mock по transport', () => {
    const p = createLlmProvider({
      settings: { ...DEFAULT_LLM_SETTINGS, transport: 'mock', provider: 'gigachat' },
    });
    expect(p.id).toBe('mock');
  });

  it('выбирает gigachat по умолчанию', () => {
    const p = createLlmProvider({
      settings: { ...DEFAULT_LLM_SETTINGS, allowSend: true, credentials: 'abc' },
    });
    expect(p.id).toBe('gigachat');
  });
});

describe('gigachat provider guards', () => {
  it('требует allowSend', async () => {
    const provider = new GigaChatProvider({
      settings: { ...DEFAULT_LLM_SETTINGS, allowSend: false, credentials: 'key' },
    });
    await expect(provider.markupContent('текст')).rejects.toThrow(/выключена/i);
  });

  it('требует credentials', async () => {
    const provider = new GigaChatProvider({
      settings: {
        ...DEFAULT_LLM_SETTINGS,
        allowSend: true,
        credentials: '',
        transport: 'proxy',
      },
    });
    await expect(provider.markupContent('текст')).rejects.toThrow(/ключ/i);
  });

  it('парсит ответ через proxy fetch', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  sections: [{ title: 'T', heading: 'H', body: 'B', facts: [], quotes: [] }],
                }),
              },
            },
          ],
          model: 'GigaChat-2-Pro',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = new GigaChatProvider({
      settings: {
        ...DEFAULT_LLM_SETTINGS,
        allowSend: true,
        credentials: 'dGVzdA==',
        transport: 'proxy',
        proxyBaseUrl: 'http://localhost:8787',
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await provider.markupContent('Сплошной текст для теста');
    expect(result.sections[0].title).toBe('T');
    expect(fetchImpl).toHaveBeenCalled();
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(call[0])).toContain('/v1/chat');
    expect(call[1]?.method).toBe('POST');
  });

  it('мапит HTTP-ошибки', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('upstream boom', { status: 502, statusText: 'Bad Gateway' }),
    );
    const provider = new GigaChatProvider({
      settings: {
        ...DEFAULT_LLM_SETTINGS,
        allowSend: true,
        credentials: 'dGVzdA==',
        transport: 'proxy',
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(provider.markupContent('x')).rejects.toThrow(/502/);
  });
});

describe('limits and soft sort', () => {
  it('обрезает длинный текст', () => {
    const long = 'я'.repeat(100);
    const result = truncateText(long, 40);
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeLessThan(long.length);
  });

  it('сортирует с LLM-подсказкой, не меняя score', () => {
    const versions = [
      { id: 'a', score: { total: 0.8 } },
      { id: 'b', score: { total: 0.79 } },
    ];
    const sorted = sortVersionsWithLlmHint(versions, { b: 1, a: 0 }, 0.5);
    expect(sorted[0].id).toBe('b');
    expect(versions[0].score.total).toBe(0.8);
  });

  it('компактно сериализует draft для проверки', () => {
    const draft = createEmptyStripDraft();
    draft.sections[0].heading = 'H';
    draft.sections[0].body = 'B';
    const payload = draftToCheckPayload(draft);
    expect(payload.includes('\n  ')).toBe(false);
    expect(payload).toContain('"heading":"H"');
  });
});

describe('session usage and cache', () => {
  it('накапливает токены и кэширует повтор', async () => {
    const usage = new SessionUsageStore();
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  sections: [{ title: 'T', heading: 'H', body: 'B', facts: [], quotes: [] }],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const provider = new GigaChatProvider({
      settings: {
        ...DEFAULT_LLM_SETTINGS,
        allowSend: true,
        credentials: 'dGVzdA==',
        transport: 'proxy',
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      usageStore: usage,
    });
    await provider.markupContent('один и тот же текст');
    await provider.markupContent('один и тот же текст');
    expect(calls).toBe(1);
    expect(usage.snapshot().totalTokens).toBe(30);
    expect(usage.snapshot().byOperation.markup).toBe(30);
  });
});
