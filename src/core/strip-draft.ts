import type { Asset, ContentRole, ImportedMaterial } from './schema';
import { createId } from './schema';
import { countChars } from './content';

/** Структурированный черновик одной полосы: роли текста разделены явно. */
export interface StripPhoto {
  id: string;
  name: string;
  width: number;
  height: number;
  sourceRef: string;
  dataUrl?: string;
  caption: string;
}

export interface StripDraft {
  heading: string;
  subheading: string;
  body: string;
  photos: StripPhoto[];
}

export function createEmptyStripDraft(): StripDraft {
  return {
    heading: '',
    subheading: '',
    body: '',
    photos: [],
  };
}

export function stripDraftToMaterials(draft: StripDraft): {
  materials: ImportedMaterial[];
  assets: Asset[];
} {
  const materials: ImportedMaterial[] = [];
  const assets: Asset[] = [];

  const heading = draft.heading.trim();
  if (heading) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Заголовок',
      text: heading,
      roleHint: 'heading',
    });
  }

  const subheading = draft.subheading.trim();
  if (subheading) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Подзаголовок',
      text: subheading,
      roleHint: 'subheading',
    });
  }

  const body = draft.body.trim();
  if (body) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Основной текст',
      text: body,
      roleHint: 'body',
    });
  }

  for (const photo of draft.photos) {
    assets.push({
      id: photo.id,
      kind: 'image',
      name: photo.name,
      width: photo.width,
      height: photo.height,
      sourceRef: photo.sourceRef,
      dataUrl: photo.dataUrl,
    });
    materials.push({
      kind: 'image',
      id: photo.id,
      name: photo.name,
      width: photo.width,
      height: photo.height,
      sourceRef: photo.sourceRef,
      dataUrl: photo.dataUrl,
      caption: photo.caption.trim() || undefined,
    });
  }

  return { materials, assets };
}

export function materialsToStripDraft(
  materials: ImportedMaterial[],
  assets: Asset[] = [],
): StripDraft {
  const draft = createEmptyStripDraft();
  const assetById = new Map(assets.map((a) => [a.id, a]));

  for (const item of materials) {
    if (item.kind === 'text') {
      const role = item.roleHint ?? guessRoleFromName(item.name);
      if (role === 'heading' && !draft.heading) {
        draft.heading = item.text;
      } else if (role === 'subheading' && !draft.subheading) {
        draft.subheading = item.text;
      } else if (role === 'body' || (!draft.body && role !== 'heading' && role !== 'subheading')) {
        draft.body = draft.body ? `${draft.body}\n\n${item.text}` : item.text;
      } else if (role === 'heading') {
        draft.body = draft.body ? `${draft.body}\n\n${item.text}` : item.text;
      }
      continue;
    }

    const asset = assetById.get(item.id);
    draft.photos.push({
      id: item.id,
      name: item.name,
      width: item.width,
      height: item.height,
      sourceRef: item.sourceRef,
      dataUrl: item.dataUrl ?? asset?.dataUrl,
      caption: item.caption ?? '',
    });
  }

  return draft;
}

function guessRoleFromName(name: string): ContentRole {
  const lower = name.toLowerCase();
  if (lower.includes('подзаг') || lower.includes('sub')) return 'subheading';
  if (lower.includes('загол') || lower.includes('head') || lower.includes('title')) return 'heading';
  return 'body';
}

export function summarizeStripDraft(draft: StripDraft): {
  hasHeading: boolean;
  hasSubheading: boolean;
  hasBody: boolean;
  photos: number;
  captions: number;
  totalChars: number;
  ready: boolean;
} {
  const photos = draft.photos.length;
  const captions = draft.photos.filter((p) => p.caption.trim()).length;
  const totalChars =
    countChars(draft.heading) +
    countChars(draft.subheading) +
    countChars(draft.body) +
    draft.photos.reduce((acc, p) => acc + countChars(p.caption), 0);

  const hasHeading = Boolean(draft.heading.trim());
  const hasBody = Boolean(draft.body.trim());
  return {
    hasHeading,
    hasSubheading: Boolean(draft.subheading.trim()),
    hasBody,
    photos,
    captions,
    totalChars,
    ready: hasHeading && hasBody && photos > 0,
  };
}

/** Берёт тексты из импорта выделения и раскладывает по ролям по порядку. */
export function assignSelectionTextsToDraft(
  draft: StripDraft,
  texts: string[],
  target: 'heading' | 'subheading' | 'body' | 'auto',
): StripDraft {
  const cleaned = texts.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) return draft;

  if (target === 'heading') {
    return { ...draft, heading: cleaned[0] };
  }
  if (target === 'subheading') {
    return { ...draft, subheading: cleaned[0] };
  }
  if (target === 'body') {
    return { ...draft, body: cleaned.join('\n\n') };
  }

  // auto: первый короткий → заголовок, второй короткий → подзаголовок, остальное → body
  const next = { ...draft };
  let rest = [...cleaned];
  if (!next.heading && rest[0] && rest[0].length < 160) {
    next.heading = rest[0];
    rest = rest.slice(1);
  }
  if (!next.subheading && rest[0] && rest[0].length < 220) {
    next.subheading = rest[0];
    rest = rest.slice(1);
  }
  if (rest.length) {
    next.body = next.body ? `${next.body}\n\n${rest.join('\n\n')}` : rest.join('\n\n');
  }
  return next;
}
