import type { StripDraft } from '../strip-draft';
import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  LlmProvider,
  UploadedFileRef,
} from './provider';
import {
  ContentCheckResultSchema,
  LayoutCritiqueResultSchema,
  MarkupResultSchema,
  type ContentCheckResult,
  type LayoutCritiqueResult,
  type MarkupResult,
} from './schemas';

/**
 * Локальный mock/dry-run без сети — для проверки UI и контрактов JSON.
 */
export class MockLlmProvider implements LlmProvider {
  readonly id = 'mock';

  async chat(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const user = request.messages.find((m) => m.role === 'user')?.content ?? '';
    if (user.includes('РАЗМЕТКА') || user.toLowerCase().includes('разбей')) {
      return { content: JSON.stringify(sampleMarkup()), model: 'mock' };
    }
    if (user.includes('ПРОВЕРКА') || user.toLowerCase().includes('корректор')) {
      return { content: JSON.stringify(sampleCheck()), model: 'mock' };
    }
    return { content: JSON.stringify(sampleCritique()), model: 'mock' };
  }

  async uploadImage(_png: string, filename = 'preview.png'): Promise<UploadedFileRef> {
    return { id: 'mock-file-1', filename };
  }

  async markupContent(rawText: string): Promise<MarkupResult> {
    const paragraphs = rawText
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length <= 1) {
      return MarkupResultSchema.parse(sampleMarkup(rawText));
    }
    const sections = paragraphs.slice(0, 4).map((p, i) => {
      const lines = p.split('\n');
      const first = lines[0] ?? `Блок ${i + 1}`;
      const rest = lines.slice(1).join('\n').trim() || p;
      return {
        title: `Блок ${i + 1}`,
        kicker: '',
        heading: first.slice(0, 80),
        subheading: '',
        lead: '',
        body: rest,
        facts: [] as string[],
        quotes: [] as string[],
      };
    });
    return MarkupResultSchema.parse({ sections });
  }

  async checkContent(draft: StripDraft): Promise<ContentCheckResult> {
    const issues = [];
    for (const section of draft.sections) {
      if (section.bodyEnabled && /lorem ipsum/i.test(section.body)) {
        issues.push({
          severity: 'warning' as const,
          code: 'placeholder_text',
          message: 'Похоже на placeholder (lorem ipsum)',
          sectionId: section.id,
          sectionTitle: section.title,
          field: 'body',
        });
      }
      if (section.bodyEnabled && /…\s*$|\.\.\.\s*$/.test(section.body.trim())) {
        issues.push({
          severity: 'warning' as const,
          code: 'truncated_phrase',
          message: 'Текст обрывается многоточием — проверьте полноту',
          sectionId: section.id,
          field: 'body',
        });
      }
      for (const photo of section.photos) {
        if (photo.captionEnabled && photo.caption.trim() && photo.caption.trim().length < 3) {
          issues.push({
            severity: 'info' as const,
            code: 'short_caption',
            message: 'Слишком короткая подпись',
            sectionId: section.id,
            photoId: photo.id,
            field: 'caption',
          });
        }
      }
    }
    if (!issues.length) {
      return ContentCheckResultSchema.parse(sampleCheck());
    }
    return ContentCheckResultSchema.parse({
      summary: `Найдено замечаний: ${issues.length}`,
      issues,
    });
  }

  async critiqueLayout(input: {
    description: string;
    imageBase64?: string;
  }): Promise<LayoutCritiqueResult> {
    const hasImage = Boolean(input.imageBase64);
    return LayoutCritiqueResultSchema.parse({
      score: hasImage ? 0.72 : 0.65,
      summary: hasImage
        ? 'Mock: оценка по описанию и превью. Композиция в целом читаемая.'
        : 'Mock: оценка только по описанию (без картинки).',
      issues: [
        {
          severity: 'info',
          category: 'composition',
          message: 'Проверьте баланс текстовых и графических масс на развороте',
        },
        {
          severity: 'warning',
          category: 'emptiness',
          message: 'Возможны крупные незаполненные зоны — сверьте с сеткой',
        },
      ],
    });
  }
}

function sampleMarkup(seed = ''): MarkupResult {
  const body =
    seed.trim() ||
    'Основной текст блока. Здесь редакционный абзац для проверки разметки.';
  return {
    sections: [
      {
        title: 'Блок 1',
        kicker: 'Рубрика',
        heading: 'Заголовок первого блока',
        subheading: 'Подзаголовок',
        lead: 'Краткий лид.',
        body,
        facts: ['42 — пример фактоида'],
        quotes: ['«Цитата из текста»'],
      },
    ],
  };
}

function sampleCheck(): ContentCheckResult {
  return {
    summary: 'Mock: явных критичных ошибок нет',
    issues: [
      {
        severity: 'info',
        code: 'mock_ok',
        message: 'Проверка в режиме mock — замечания демонстрационные',
      },
    ],
  };
}

function sampleCritique(): LayoutCritiqueResult {
  return {
    score: 0.7,
    summary: 'Mock-критика: полоса в целом сбалансирована',
    issues: [
      {
        severity: 'info',
        category: 'readability',
        message: 'Следите за длиной строки и контрастом текста',
      },
    ],
  };
}
