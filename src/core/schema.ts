import { z } from 'zod';

export const SCHEMA_VERSION = 1;

export const RectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type Rect = z.infer<typeof RectSchema>;

export const FocalPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type FocalPoint = z.infer<typeof FocalPointSchema>;

export const PageTypeSchema = z.enum([
  'cover',
  'chapter-opener',
  'editorial',
  'photo-led',
  'gallery',
  'poster',
  'colophon',
]);
export type PageType = z.infer<typeof PageTypeSchema>;

export const ContentRoleSchema = z.enum([
  'kicker',
  'heading',
  'subheading',
  'lead',
  'body',
  'image',
  'caption',
  'quote',
  'fact',
  'credit',
  'footnote',
  'runningHeader',
  'folio',
]);
export type ContentRole = z.infer<typeof ContentRoleSchema>;

export const TypeAlignSchema = z.enum(['left', 'right', 'center', 'justify']);
export type TypeAlign = z.infer<typeof TypeAlignSchema>;

export const TypeStyleSchema = z.object({
  family: z.string().min(1),
  style: z.string().min(1),
  size: z.number().positive(),
  lineHeight: z.number().positive(),
  tracking: z.number(),
  align: TypeAlignSchema,
});
export type TypeStyle = z.infer<typeof TypeStyleSchema>;

export const GridSpecSchema = z.object({
  id: z.string().min(1),
  columns: z.number().int().min(1).max(12),
  rows: z.number().int().min(1).max(12),
  columnGap: z.number().min(0),
  rowGap: z.number().min(0),
  columnWeights: z.array(z.number().positive()).optional(),
  rowWeights: z.array(z.number().positive()).optional(),
});
export type GridSpec = z.infer<typeof GridSpecSchema>;

export const CompositionRulesSchema = z.object({
  minBodySize: z.number().positive().default(9),
  maxBodySize: z.number().positive().default(11),
  targetCharsPerLine: z
    .object({
      min: z.number().int().positive().default(45),
      max: z.number().int().positive().default(75),
    })
    .default({ min: 45, max: 75 }),
  allowBleedForPageTypes: z.array(PageTypeSchema).default(['poster']),
  maxPosterSpreadsInARow: z.number().int().min(0).default(1),
  /** Минимум строк в конце полосы, если текст продолжается (висячая строка). */
  minWidowLines: z.number().int().min(1).default(2),
  /** Минимум строк переноса на следующую полосу (сирота). */
  minOrphanLines: z.number().int().min(1).default(2),
  /** Минимальная высота текстового блока в долях интерлиньяжа до переноса. */
  minBlockLinesBeforeBreak: z.number().int().min(1).default(3),
});
export type CompositionRules = z.infer<typeof CompositionRulesSchema>;

export const ReferenceEvidenceSchema = z.object({
  id: z.string(),
  kind: z.enum(['margin', 'column', 'baseline', 'type-style', 'page-type']),
  confidence: z.number().min(0).max(1),
  sourcePageIds: z.array(z.string()),
  note: z.string().optional(),
});
export type ReferenceEvidence = z.infer<typeof ReferenceEvidenceSchema>;

export const DesignSystemSchema = z.object({
  page: z.object({
    width: z.number().positive(),
    height: z.number().positive(),
    facingPages: z.boolean(),
  }),
  margins: z.object({
    top: z.number().min(0),
    bottom: z.number().min(0),
    inner: z.number().min(0),
    outer: z.number().min(0),
  }),
  gridCandidates: z.array(GridSpecSchema),
  baseline: z.object({
    step: z.number().positive(),
    offset: z.number(),
  }),
  typeStyles: z.record(z.string(), TypeStyleSchema),
  colors: z.object({
    paper: z.string(),
    text: z.string(),
    heading: z.string().default('#161616'),
    accent: z.string(),
  }),
  rules: CompositionRulesSchema,
  pageTypes: z.array(PageTypeSchema),
  referenceEvidence: z.array(ReferenceEvidenceSchema).optional(),
});
export type DesignSystem = z.infer<typeof DesignSystemSchema>;

export const AssetSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('image'),
  name: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  sourceRef: z.string(),
  focalPoint: FocalPointSchema.optional(),
  /** Base64 PNG/JPEG для локальных фикстур и импорта из UI (не дублировать в версиях). */
  dataUrl: z.string().optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const ContentBlockSchema = z.object({
  id: z.string().min(1),
  role: ContentRoleSchema,
  text: z.string().optional(),
  assetId: z.string().optional(),
  linkedTo: z.string().optional(),
  priority: z.number(),
  chapterId: z.string(),
  order: z.number().int(),
  /** Смысловой блок полосы (заголовок+текст+врезки). */
  sectionId: z.string().optional(),
  sectionTitle: z.string().optional(),
});
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const ChapterSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  blocks: z.array(ContentBlockSchema),
});
export type Chapter = z.infer<typeof ChapterSchema>;

export const LayoutBlockSchema = z.object({
  id: z.string().min(1),
  contentId: z.string().min(1),
  pageId: z.string().min(1),
  rect: RectSchema,
  styleId: z.string().optional(),
  /** Полуоткрытый диапазон UTF-16 [start, end). */
  textRange: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
  imageCrop: RectSchema.optional(),
  sectionId: z.string().optional(),
});
export type LayoutBlock = z.infer<typeof LayoutBlockSchema>;

export const PageLayoutSchema = z.object({
  id: z.string().min(1),
  pageType: PageTypeSchema,
  pageIndex: z.number().int().nonnegative(),
  side: z.enum(['single', 'left', 'right']),
  gridId: z.string(),
  blocks: z.array(LayoutBlockSchema),
  warnings: z.array(z.string()).default([]),
  chapterId: z.string().optional(),
  chapterTitle: z.string().optional(),
  /** Логический номер полосы (folio), 1-based. */
  folioNumber: z.number().int().positive().optional(),
  /** Имя для экспорта / UI. */
  exportName: z.string().optional(),
});
export type PageLayout = z.infer<typeof PageLayoutSchema>;

export const SpreadKindSchema = z.enum(['editorial', 'poster', 'blank', 'cover']);
export type SpreadKind = z.infer<typeof SpreadKindSchema>;

export const SpreadLayoutSchema = z.object({
  id: z.string().min(1),
  leftPageId: z.string().optional(),
  rightPageId: z.string().optional(),
  singlePageId: z.string().optional(),
  kind: SpreadKindSchema.default('editorial'),
  chapterId: z.string().optional(),
  label: z.string().optional(),
});
export type SpreadLayout = z.infer<typeof SpreadLayoutSchema>;

export const ScoreBreakdownSchema = z.object({
  referenceFit: z.number().min(0).max(1),
  hierarchy: z.number().min(0).max(1),
  imageIntegrity: z.number().min(0).max(1),
  balance: z.number().min(0).max(1),
  rhythm: z.number().min(0).max(1),
  novelty: z.number().min(0).max(1),
  total: z.number().min(0).max(1),
});
export type ScoreBreakdown = z.infer<typeof ScoreBreakdownSchema>;

export const LayoutVersionSchema = z.object({
  id: z.string().min(1),
  parentVersionId: z.string().optional(),
  seed: z.number().int(),
  designSystemRevision: z.string(),
  pages: z.array(PageLayoutSchema),
  spreads: z.array(SpreadLayoutSchema),
  score: ScoreBreakdownSchema,
  createdAt: z.string(),
  label: z.string().optional(),
});
export type LayoutVersion = z.infer<typeof LayoutVersionSchema>;

export const LayoutLockSchema = z.object({
  id: z.string().min(1),
  target: z.enum(['geometry', 'content', 'style', 'crop', 'page']),
  pageId: z.string().optional(),
  blockId: z.string().optional(),
});
export type LayoutLock = z.infer<typeof LayoutLockSchema>;

export const BookProjectSchema = z.object({
  schemaVersion: z.number().int().positive(),
  id: z.string().min(1),
  title: z.string(),
  design: DesignSystemSchema,
  chapters: z.array(ChapterSchema),
  assets: z.array(AssetSchema),
  versions: z.array(LayoutVersionSchema),
  activeVersionId: z.string().optional(),
  locks: z.array(LayoutLockSchema),
});
export type BookProject = z.infer<typeof BookProjectSchema>;

export const ValidationIssueSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  code: z.string(),
  message: z.string(),
  pageId: z.string().optional(),
  blockId: z.string().optional(),
});
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

export const ValidationReportSchema = z.object({
  ok: z.boolean(),
  issues: z.array(ValidationIssueSchema),
});
export type ValidationReport = z.infer<typeof ValidationReportSchema>;

export type ImportedMaterial =
  | {
      kind: 'text';
      id: string;
      name: string;
      text: string;
      roleHint?: ContentRole;
      sectionId?: string;
      sectionTitle?: string;
    }
  | {
      kind: 'image';
      id: string;
      name: string;
      width: number;
      height: number;
      sourceRef: string;
      dataUrl?: string;
      caption?: string;
      sectionId?: string;
      sectionTitle?: string;
    };

export function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}
