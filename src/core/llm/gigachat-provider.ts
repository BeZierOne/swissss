import type { StripDraft } from '../strip-draft';
import { parseJsonWithSchema } from './json';
import { assertConsent, assertCredentials, truncateText } from './limits';
import {
  contentCheckSystemPrompt,
  critiqueSystemPrompt,
  draftToCheckPayload,
  markupSystemPrompt,
} from './prompts';
import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  CreateProviderOptions,
  LlmProvider,
  UploadedFileRef,
} from './provider';
import {
  ContentCheckResultSchema,
  LayoutCritiqueResultSchema,
  MarkupResultSchema,
  type ContentCheckResult,
  type LayoutCritiqueResult,
  type LlmSettings,
  type MarkupResult,
} from './schemas';
import {
  hashPayload,
  ResponseCache,
  sharedSessionUsage,
  type SessionUsageStore,
} from './usage';

const MARKUP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sections'],
  properties: {
    sections: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: {
          title: { type: 'string' },
          kicker: { type: 'string' },
          heading: { type: 'string' },
          subheading: { type: 'string' },
          lead: { type: 'string' },
          body: { type: 'string' },
          facts: { type: 'array', items: { type: 'string' } },
          quotes: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const;

const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['issues'],
  properties: {
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'code', 'message'],
        properties: {
          severity: { type: 'string', enum: ['error', 'warning', 'info'] },
          code: { type: 'string' },
          message: { type: 'string' },
          sectionId: { type: 'string' },
          sectionTitle: { type: 'string' },
          field: { type: 'string' },
          photoId: { type: 'string' },
        },
      },
    },
  },
} as const;

const CRITIQUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'summary', 'issues'],
  properties: {
    score: { type: 'number', minimum: 0, maximum: 1 },
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'category', 'message'],
        properties: {
          severity: { type: 'string', enum: ['error', 'warning', 'info'] },
          category: {
            type: 'string',
            enum: ['overload', 'emptiness', 'readability', 'composition', 'other'],
          },
          message: { type: 'string' },
        },
      },
    },
  },
} as const;

/**
 * Клиент GigaChat: по умолчанию через локальный прокси (CORS + сертификаты Минцифры).
 * Режим `direct` оставлен для эксперимента — с высокой вероятностью упадёт из UI-iframe.
 */
export class GigaChatProvider implements LlmProvider {
  readonly id = 'gigachat';
  private readonly settings: LlmSettings;
  private readonly fetchImpl: typeof fetch;
  private readonly usageStore: SessionUsageStore;
  private readonly cache: ResponseCache<ChatCompletionResult> | null;

  constructor(options: CreateProviderOptions) {
    this.settings = options.settings;
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    this.usageStore = options.usageStore ?? sharedSessionUsage;
    this.cache = options.enableResponseCache === false ? null : new ResponseCache(24);
  }

  async chat(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    assertConsent(this.settings.allowSend);
    assertCredentials(this.settings.credentials, this.settings.transport);

    const cacheKey = hashPayload([
      this.settings.model,
      this.settings.transport,
      request.operation ?? 'chat',
      request.temperature ?? null,
      request.maxTokens ?? null,
      request.jsonSchema ?? null,
      request.messages,
    ]);
    const cached = this.cache?.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
    }

    const result =
      this.settings.transport === 'proxy'
        ? await this.chatViaProxy(request)
        : await this.chatDirect(request);

    if (result.usage) {
      this.usageStore.add(
        {
          promptTokens: result.usage.promptTokens ?? 0,
          completionTokens: result.usage.completionTokens ?? 0,
          totalTokens: result.usage.totalTokens ?? 0,
          precachedPromptTokens: result.usage.precachedPromptTokens,
        },
        request.operation ?? 'chat',
      );
    }
    this.cache?.set(cacheKey, result);
    return result;
  }

  async uploadImage(pngBase64OrDataUrl: string, filename = 'preview.png'): Promise<UploadedFileRef> {
    assertConsent(this.settings.allowSend);
    assertCredentials(this.settings.credentials, this.settings.transport);

    const bytes = dataUrlToBytes(pngBase64OrDataUrl);
    if (this.settings.transport === 'proxy') {
      return this.uploadViaProxy(bytes, filename);
    }
    return this.uploadDirect(bytes, filename);
  }

  async markupContent(rawText: string): Promise<MarkupResult> {
    const { text } = truncateText(rawText, this.settings.maxTextChars);
    const result = await this.chat({
      operation: 'markup',
      messages: [
        { role: 'system', content: markupSystemPrompt() },
        { role: 'user', content: `РАЗМЕТКА\n${text}` },
      ],
      jsonSchema: MARKUP_SCHEMA as unknown as Record<string, unknown>,
      temperature: 0.2,
      maxTokens: 2048,
    });
    return parseJsonWithSchema(result.content, MarkupResultSchema);
  }

  async checkContent(draft: StripDraft): Promise<ContentCheckResult> {
    const payload = draftToCheckPayload(draft);
    const { text } = truncateText(payload, this.settings.maxTextChars);
    const result = await this.chat({
      operation: 'check',
      messages: [
        { role: 'system', content: contentCheckSystemPrompt() },
        { role: 'user', content: `ПРОВЕРКА\n${text}` },
      ],
      jsonSchema: CHECK_SCHEMA as unknown as Record<string, unknown>,
      temperature: 0.1,
      maxTokens: 1024,
    });
    return parseJsonWithSchema(result.content, ContentCheckResultSchema);
  }

  async critiqueLayout(input: {
    description: string;
    imageBase64?: string;
  }): Promise<LayoutCritiqueResult> {
    const { text } = truncateText(input.description, this.settings.maxTextChars);
    let attachments: string[] | undefined;
    if (input.imageBase64) {
      try {
        const file = await this.uploadImage(input.imageBase64, 'layout-preview.png');
        attachments = [file.id];
      } catch (error) {
        // Картинка опциональна: продолжаем по текстовому описанию.
        console.warn('GigaChat: не удалось загрузить превью', error);
      }
    }
    const result = await this.chat({
      operation: 'critique',
      messages: [
        { role: 'system', content: critiqueSystemPrompt() },
        {
          role: 'user',
          content: `ОЦЕНКА\n${text}`,
          attachments,
        },
      ],
      jsonSchema: CRITIQUE_SCHEMA as unknown as Record<string, unknown>,
      temperature: 0.3,
      maxTokens: 800,
    });
    return parseJsonWithSchema(result.content, LayoutCritiqueResultSchema);
  }

  private async chatViaProxy(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const url = `${trimSlash(this.settings.proxyBaseUrl)}/v1/chat`;
    const body = {
      credentials: this.settings.credentials,
      scope: this.settings.scope,
      model: this.settings.model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.attachments?.length ? { attachments: m.attachments } : {}),
      })),
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      ...(request.jsonSchema
        ? {
            response_format: {
              type: 'json_schema',
              schema: request.jsonSchema,
              strict: true,
            },
          }
        : {}),
    };
    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    return parseChatResponse(response);
  }

  private async chatDirect(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    const token = await this.oauthDirect();
    const url = 'https://api.giga.chat/v1/chat/completions';
    const body = {
      model: this.settings.model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.attachments?.length ? { attachments: m.attachments } : {}),
      })),
      stream: false,
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      ...(request.jsonSchema
        ? {
            response_format: {
              type: 'json_schema',
              schema: request.jsonSchema,
              strict: true,
            },
          }
        : {}),
    };
    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    return parseChatResponse(response);
  }

  private async oauthDirect(): Promise<string> {
    const rqUid = cryptoRandomUuid();
    const response = await this.fetchWithTimeout(
      'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          RqUID: rqUid,
          Authorization: `Basic ${normalizeBasicCredentials(this.settings.credentials)}`,
        },
        body: `scope=${encodeURIComponent(this.settings.scope)}`,
      },
    );
    if (!response.ok) {
      const detail = await safeText(response);
      throw new Error(`OAuth GigaChat ${response.status}: ${detail}`);
    }
    const data = (await response.json()) as { access_token?: string };
    if (!data.access_token) throw new Error('OAuth GigaChat: нет access_token');
    return data.access_token;
  }

  private async uploadViaProxy(bytes: Uint8Array, filename: string): Promise<UploadedFileRef> {
    const url = `${trimSlash(this.settings.proxyBaseUrl)}/v1/files`;
    const form = new FormData();
    form.set('purpose', 'general');
    form.set('credentials', this.settings.credentials);
    form.set('scope', this.settings.scope);
    form.set('file', uint8ToBlob(bytes, 'image/png'), filename);
    const response = await this.fetchWithTimeout(url, { method: 'POST', body: form });
    if (!response.ok) {
      throw new Error(`Загрузка файла ${response.status}: ${await safeText(response)}`);
    }
    const data = (await response.json()) as { id?: string; filename?: string };
    if (!data.id) throw new Error('Загрузка файла: нет id');
    return { id: data.id, filename: data.filename ?? filename };
  }

  private async uploadDirect(bytes: Uint8Array, filename: string): Promise<UploadedFileRef> {
    const token = await this.oauthDirect();
    const form = new FormData();
    form.set('purpose', 'general');
    form.set('file', uint8ToBlob(bytes, 'image/png'), filename);
    const response = await this.fetchWithTimeout('https://api.giga.chat/v1/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body: form,
    });
    if (!response.ok) {
      throw new Error(`Загрузка файла ${response.status}: ${await safeText(response)}`);
    }
    const data = (await response.json()) as { id?: string; filename?: string };
    if (!data.id) throw new Error('Загрузка файла: нет id');
    return { id: data.id, filename: data.filename ?? filename };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.settings.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Таймаут GigaChat (${this.settings.timeoutMs} мс)`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function parseChatResponse(response: Response): Promise<ChatCompletionResult> {
  if (!response.ok) {
    throw new Error(`GigaChat chat ${response.status}: ${await safeText(response)}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      precached_prompt_tokens?: number;
    };
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('GigaChat: пустой content в ответе');
  }
  return {
    content,
    model: data.model,
    usage: data.usage
      ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens,
          precachedPromptTokens: data.usage.precached_prompt_tokens,
        }
      : undefined,
  };
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function normalizeBasicCredentials(value: string): string {
  const trimmed = value.trim();
  if (trimmed.toLowerCase().startsWith('basic ')) {
    return trimmed.slice(6).trim();
  }
  return trimmed;
}

function dataUrlToBytes(input: string): Uint8Array {
  const base64 = input.includes(',') ? input.split(',', 2)[1]! : input;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function uint8ToBlob(bytes: Uint8Array, type: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type });
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '';
  }
}

function cryptoRandomUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
