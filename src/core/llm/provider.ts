import type {
  ContentCheckResult,
  LayoutCritiqueResult,
  LlmSettings,
  MarkupResult,
} from './schemas';
import type { StripDraft } from '../strip-draft';

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Идентификаторы файлов GigaChat (attachments). */
  attachments?: string[];
};

export type ChatCompletionRequest = {
  messages: ChatMessage[];
  /** JSON Schema object for response_format.json_schema */
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  /** Метка для счётчика сессии (markup/check/critique). */
  operation?: string;
};

export type ChatCompletionResult = {
  content: string;
  model?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    precachedPromptTokens?: number;
  };
  /** Ответ из локального кэша одинаковых запросов. */
  fromCache?: boolean;
};

export type UploadedFileRef = {
  id: string;
  filename?: string;
};

export interface LlmProvider {
  readonly id: string;
  chat(request: ChatCompletionRequest): Promise<ChatCompletionResult>;
  uploadImage?(pngBase64OrDataUrl: string, filename?: string): Promise<UploadedFileRef>;
  markupContent(rawText: string): Promise<MarkupResult>;
  checkContent(draft: StripDraft): Promise<ContentCheckResult>;
  critiqueLayout(input: {
    description: string;
    imageBase64?: string;
  }): Promise<LayoutCritiqueResult>;
}

export type CreateProviderOptions = {
  settings: LlmSettings;
  /** Для тестов / dry-run UI. */
  fetchImpl?: typeof fetch;
  /** Накопитель токенов сессии (UI). */
  usageStore?: import('./usage').SessionUsageStore;
  /** Кэш одинаковых chat-ответов. */
  enableResponseCache?: boolean;
};
