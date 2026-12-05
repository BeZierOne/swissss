import { z } from 'zod';

/** Предложенная разметка сплошного текста на смысловые блоки. */
export const MarkupSectionSchema = z.object({
  title: z.string().min(1),
  kicker: z.string().optional().default(''),
  heading: z.string().optional().default(''),
  subheading: z.string().optional().default(''),
  lead: z.string().optional().default(''),
  body: z.string().optional().default(''),
  facts: z.array(z.string()).optional().default([]),
  quotes: z.array(z.string()).optional().default([]),
});
export type MarkupSection = z.infer<typeof MarkupSectionSchema>;

export const MarkupResultSchema = z.object({
  sections: z.array(MarkupSectionSchema).min(1),
});
export type MarkupResult = z.infer<typeof MarkupResultSchema>;

export const ContentIssueSeveritySchema = z.enum(['error', 'warning', 'info']);
export type ContentIssueSeverity = z.infer<typeof ContentIssueSeveritySchema>;

export const ContentIssueSchema = z.object({
  severity: ContentIssueSeveritySchema,
  code: z.string().min(1),
  message: z.string().min(1),
  sectionId: z.string().optional(),
  sectionTitle: z.string().optional(),
  field: z.string().optional(),
  photoId: z.string().optional(),
});
export type ContentIssue = z.infer<typeof ContentIssueSchema>;

export const ContentCheckResultSchema = z.object({
  issues: z.array(ContentIssueSchema),
  summary: z.string().optional().default(''),
});
export type ContentCheckResult = z.infer<typeof ContentCheckResultSchema>;

export const CritiqueCategorySchema = z.enum([
  'overload',
  'emptiness',
  'readability',
  'composition',
  'other',
]);
export type CritiqueCategory = z.infer<typeof CritiqueCategorySchema>;

export const CritiqueIssueSchema = z.object({
  severity: ContentIssueSeveritySchema,
  category: CritiqueCategorySchema,
  message: z.string().min(1),
});
export type CritiqueIssue = z.infer<typeof CritiqueIssueSchema>;

export const LayoutCritiqueResultSchema = z.object({
  /** 0..1 — подсказка для сортировки, не заменяет движковый score. */
  score: z.number().min(0).max(1),
  summary: z.string().min(1),
  issues: z.array(CritiqueIssueSchema),
});
export type LayoutCritiqueResult = z.infer<typeof LayoutCritiqueResultSchema>;

export const LlmProviderIdSchema = z.enum(['gigachat', 'mock']);
export type LlmProviderId = z.infer<typeof LlmProviderIdSchema>;

export const LlmTransportSchema = z.enum(['proxy', 'direct', 'mock']);
export type LlmTransport = z.infer<typeof LlmTransportSchema>;

export const LlmSettingsSchema = z.object({
  provider: LlmProviderIdSchema.default('gigachat'),
  /** Явное согласие на отправку текста/скринов во внешний API. По умолчанию выкл. */
  allowSend: z.boolean().default(false),
  /** Authorization key (Basic) — только clientStorage, не в git. */
  credentials: z.string().default(''),
  scope: z.string().default('GIGACHAT_API_PERS'),
  /** Pro-пул freemium: 40M; Lite (`GigaChat-2`) — 250M и дешевле по квоте. */
  model: z.string().default('GigaChat-2-Pro'),
  transport: LlmTransportSchema.default('proxy'),
  proxyBaseUrl: z.string().default('http://localhost:8787'),
  timeoutMs: z.number().int().positive().default(60_000),
  /** Лимит символов на один запрос (экономия токенов). */
  maxTextChars: z.number().int().positive().default(12_000),
});
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;

export const DEFAULT_LLM_SETTINGS: LlmSettings = LlmSettingsSchema.parse({});
