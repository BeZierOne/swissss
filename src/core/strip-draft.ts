import type { Asset, ContentRole, ImportedMaterial } from './schema';
import { createId } from './schema';
import { countChars } from './content';
import { ROLE_LABELS_RU } from './roles';

/** Текстовый блок полосы с порядком и включением. */
export interface StripTextItem {
  id: string;
  role: ContentRole;
  text: string;
  enabled: boolean;
  order: number;
}

export interface StripPhoto {
  id: string;
  name: string;
  width: number;
  height: number;
  sourceRef: string;
  dataUrl?: string;
  caption: string;
  captionEnabled: boolean;
  credit: string;
  creditEnabled: boolean;
  enabled: boolean;
  order: number;
}

export interface StripDraft {
  kicker: StripTextItem;
  heading: StripTextItem;
  subheading: StripTextItem;
  lead: StripTextItem;
  body: StripTextItem;
  facts: StripTextItem[];
  quotes: StripTextItem[];
  footnotes: StripTextItem[];
  runningHeader: StripTextItem;
  folio: StripTextItem;
  photos: StripPhoto[];
}

function textItem(role: ContentRole, order: number, text = '', enabled = true): StripTextItem {
  return { id: createId('fld'), role, text, enabled, order };
}

export function createEmptyStripDraft(): StripDraft {
  return {
    kicker: textItem('kicker', 10, '', false),
    heading: textItem('heading', 20, '', true),
    subheading: textItem('subheading', 30, '', false),
    lead: textItem('lead', 40, '', false),
    body: textItem('body', 50, '', true),
    facts: [],
    quotes: [],
    footnotes: [],
    runningHeader: textItem('runningHeader', 5, '', false),
    folio: textItem('folio', 200, '', false),
    photos: [],
  };
}

export function createStripTextItem(role: ContentRole, order: number, text = ''): StripTextItem {
  return textItem(role, order, text, true);
}

export function stripDraftToMaterials(draft: StripDraft): {
  materials: ImportedMaterial[];
  assets: Asset[];
} {
  const materials: ImportedMaterial[] = [];
  const assets: Asset[] = [];

  const singles = [
    draft.runningHeader,
    draft.kicker,
    draft.heading,
    draft.subheading,
    draft.lead,
    draft.body,
    ...draft.facts,
    ...draft.quotes,
    ...draft.footnotes,
    draft.folio,
  ].sort((a, b) => a.order - b.order);

  for (const item of singles) {
    if (!item.enabled || !item.text.trim()) continue;
    materials.push({
      kind: 'text',
      id: item.id,
      name: ROLE_LABELS_RU[item.role] ?? item.role,
      text: item.text.trim(),
      roleHint: item.role,
    });
  }

  const photos = [...draft.photos].sort((a, b) => a.order - b.order);
  for (const photo of photos) {
    if (!photo.enabled) continue;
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
      caption: photo.captionEnabled && photo.caption.trim() ? photo.caption.trim() : undefined,
    });
    if (photo.creditEnabled && photo.credit.trim()) {
      materials.push({
        kind: 'text',
        id: createId('txt'),
        name: `${ROLE_LABELS_RU.credit} · ${photo.name}`,
        text: photo.credit.trim(),
        roleHint: 'credit',
      });
    }
  }

  return { materials, assets };
}

export function materialsToStripDraft(
  materials: ImportedMaterial[],
  assets: Asset[] = [],
): StripDraft {
  const draft = createEmptyStripDraft();
  const assetById = new Map(assets.map((a) => [a.id, a]));
  let factOrder = 60;
  let quoteOrder = 70;
  let footnoteOrder = 180;
  let photoOrder = 100;

  for (const item of materials) {
    if (item.kind === 'text') {
      const role = item.roleHint ?? guessRoleFromName(item.name);
      const applySingleton = (key: keyof StripDraft) => {
        const field = draft[key];
        if (field && typeof field === 'object' && 'role' in field && !Array.isArray(field)) {
          const target = field as StripTextItem;
          if (!target.text) {
            target.text = item.text;
            target.enabled = true;
            target.id = item.id || target.id;
          } else if (key === 'body') {
            target.text = `${target.text}\n\n${item.text}`;
          }
        }
      };

      if (role === 'kicker') applySingleton('kicker');
      else if (role === 'heading') applySingleton('heading');
      else if (role === 'subheading') applySingleton('subheading');
      else if (role === 'lead') applySingleton('lead');
      else if (role === 'body') applySingleton('body');
      else if (role === 'runningHeader') applySingleton('runningHeader');
      else if (role === 'folio') applySingleton('folio');
      else if (role === 'fact') {
        draft.facts.push(createStripTextItem('fact', factOrder, item.text));
        factOrder += 1;
      } else if (role === 'quote') {
        draft.quotes.push(createStripTextItem('quote', quoteOrder, item.text));
        quoteOrder += 1;
      } else if (role === 'footnote') {
        draft.footnotes.push(createStripTextItem('footnote', footnoteOrder, item.text));
        footnoteOrder += 1;
      } else if (role === 'credit') {
        // кредит без фото кладём в footnotes-подобное поле credit через footnote list skip —
        // привяжем к первому фото без кредита, иначе отдельный факт
        const photo = draft.photos.find((p) => !p.credit.trim());
        if (photo) {
          photo.credit = item.text;
          photo.creditEnabled = true;
        } else {
          draft.facts.push(createStripTextItem('fact', factOrder, item.text));
          factOrder += 1;
        }
      } else {
        applySingleton('body');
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
      captionEnabled: Boolean(item.caption?.trim()),
      credit: '',
      creditEnabled: false,
      enabled: true,
      order: photoOrder++,
    });
  }

  return draft;
}

function guessRoleFromName(name: string): ContentRole {
  const lower = name.toLowerCase();
  if (lower.includes('надзаг') || lower.includes('рубрик') || lower.includes('kicker')) return 'kicker';
  if (lower.includes('подзаг') || lower.includes('sub')) return 'subheading';
  if (lower.includes('лид') || lower.includes('lead')) return 'lead';
  if (lower.includes('загол') || lower.includes('head') || lower.includes('title')) return 'heading';
  if (lower.includes('цитат') || lower.includes('quote')) return 'quote';
  if (lower.includes('факто') || lower.includes('fact')) return 'fact';
  if (lower.includes('сноск') || lower.includes('foot')) return 'footnote';
  if (lower.includes('колонтит') || lower.includes('running')) return 'runningHeader';
  if (lower.includes('номер') || lower.includes('folio') || lower.includes('page')) return 'folio';
  if (lower.includes('кредит') || lower.includes('credit')) return 'credit';
  return 'body';
}

export function summarizeStripDraft(draft: StripDraft): {
  hasHeading: boolean;
  hasBody: boolean;
  photos: number;
  captions: number;
  extras: number;
  totalChars: number;
  ready: boolean;
} {
  const enabledPhotos = draft.photos.filter((p) => p.enabled);
  const captions = enabledPhotos.filter((p) => p.captionEnabled && p.caption.trim()).length;
  const extras =
    Number(draft.kicker.enabled && Boolean(draft.kicker.text.trim())) +
    Number(draft.subheading.enabled && Boolean(draft.subheading.text.trim())) +
    Number(draft.lead.enabled && Boolean(draft.lead.text.trim())) +
    draft.facts.filter((f) => f.enabled && f.text.trim()).length +
    draft.quotes.filter((q) => q.enabled && q.text.trim()).length +
    draft.footnotes.filter((f) => f.enabled && f.text.trim()).length +
    Number(draft.runningHeader.enabled && Boolean(draft.runningHeader.text.trim())) +
    Number(draft.folio.enabled && Boolean(draft.folio.text.trim()));

  const allTexts = [
    draft.kicker,
    draft.heading,
    draft.subheading,
    draft.lead,
    draft.body,
    ...draft.facts,
    ...draft.quotes,
    ...draft.footnotes,
    draft.runningHeader,
    draft.folio,
  ];
  let totalChars = 0;
  for (const t of allTexts) {
    if (t.enabled) totalChars += countChars(t.text);
  }
  for (const p of enabledPhotos) {
    if (p.captionEnabled) totalChars += countChars(p.caption);
    if (p.creditEnabled) totalChars += countChars(p.credit);
  }

  const hasHeading = draft.heading.enabled && Boolean(draft.heading.text.trim());
  const hasBody = draft.body.enabled && Boolean(draft.body.text.trim());
  return {
    hasHeading,
    hasBody,
    photos: enabledPhotos.length,
    captions,
    extras,
    totalChars,
    ready: hasHeading && hasBody && enabledPhotos.length > 0,
  };
}

export type SelectionTextTarget =
  | 'kicker'
  | 'heading'
  | 'subheading'
  | 'lead'
  | 'body'
  | 'runningHeader'
  | 'folio'
  | 'auto';

export function assignSelectionTextsToDraft(
  draft: StripDraft,
  texts: string[],
  target: SelectionTextTarget,
): StripDraft {
  const cleaned = texts.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) return draft;

  if (target !== 'auto') {
    const field = draft[target];
    return {
      ...draft,
      [target]: { ...field, text: cleaned.join('\n\n'), enabled: true },
    };
  }

  const next = { ...draft };
  let rest = [...cleaned];
  if (!next.heading.text && rest[0] && rest[0].length < 160) {
    next.heading = { ...next.heading, text: rest[0], enabled: true };
    rest = rest.slice(1);
  }
  if (!next.subheading.text && rest[0] && rest[0].length < 220) {
    next.subheading = { ...next.subheading, text: rest[0], enabled: true };
    rest = rest.slice(1);
  }
  if (rest.length) {
    next.body = {
      ...next.body,
      text: next.body.text ? `${next.body.text}\n\n${rest.join('\n\n')}` : rest.join('\n\n'),
      enabled: true,
    };
  }
  return next;
}

export function nextOrderFor(role: 'fact' | 'quote' | 'footnote', draft: StripDraft): number {
  if (role === 'fact') {
    const max = draft.facts.reduce((m, f) => Math.max(m, f.order), 59);
    return max + 1;
  }
  if (role === 'quote') {
    const max = draft.quotes.reduce((m, f) => Math.max(m, f.order), 69);
    return max + 1;
  }
  const max = draft.footnotes.reduce((m, f) => Math.max(m, f.order), 179);
  return max + 1;
}
