import type { Asset, ContentRole, ImportedMaterial } from './schema';
import { createId } from './schema';
import { countChars } from './content';
import { ROLE_LABELS_RU } from './roles';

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
}

/** Смысловой блок: заголовок (+рубрика/подзаголовок/лид) + текст + врезки + свои фото. */
export interface ContentSection {
  id: string;
  title: string;
  order: number;
  enabled: boolean;
  kicker: string;
  kickerEnabled: boolean;
  heading: string;
  headingEnabled: boolean;
  subheading: string;
  subheadingEnabled: boolean;
  lead: string;
  leadEnabled: boolean;
  body: string;
  bodyEnabled: boolean;
  facts: Array<{ id: string; text: string; enabled: boolean }>;
  quotes: Array<{ id: string; text: string; enabled: boolean }>;
  photos: StripPhoto[];
}

export interface StripDraft {
  sections: ContentSection[];
  /** Фото вне блоков. */
  loosePhotos: StripPhoto[];
  footnotes: Array<{ id: string; text: string; enabled: boolean }>;
  runningHeader: string;
  runningHeaderEnabled: boolean;
  folio: string;
  folioEnabled: boolean;
}

export function createEmptySection(order = 10, title?: string): ContentSection {
  return {
    id: createId('sec'),
    title: title ?? `Блок ${Math.round(order / 10)}`,
    order,
    enabled: true,
    kicker: '',
    kickerEnabled: false,
    heading: '',
    headingEnabled: true,
    subheading: '',
    subheadingEnabled: false,
    lead: '',
    leadEnabled: false,
    body: '',
    bodyEnabled: true,
    facts: [],
    quotes: [],
    photos: [],
  };
}

export function createEmptyStripDraft(): StripDraft {
  return {
    sections: [createEmptySection(10, 'Блок 1')],
    loosePhotos: [],
    footnotes: [],
    runningHeader: '',
    runningHeaderEnabled: false,
    folio: '',
    folioEnabled: false,
  };
}

function pushText(
  materials: ImportedMaterial[],
  role: ContentRole,
  text: string,
  section: ContentSection,
): void {
  if (!text.trim()) return;
  materials.push({
    kind: 'text',
    id: createId('txt'),
    name: `${section.title} · ${ROLE_LABELS_RU[role]}`,
    text: text.trim(),
    roleHint: role,
    sectionId: section.id,
    sectionTitle: section.title,
  });
}

function pushPhoto(
  materials: ImportedMaterial[],
  assets: Asset[],
  photo: StripPhoto,
  section?: ContentSection,
): void {
  if (!photo.enabled) return;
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
    sectionId: section?.id,
    sectionTitle: section?.title,
  });
  if (photo.creditEnabled && photo.credit.trim()) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: `${section?.title ?? 'Полоса'} · ${ROLE_LABELS_RU.credit}`,
      text: photo.credit.trim(),
      roleHint: 'credit',
      sectionId: section?.id,
      sectionTitle: section?.title,
    });
  }
}

export function stripDraftToMaterials(draft: StripDraft): {
  materials: ImportedMaterial[];
  assets: Asset[];
} {
  const materials: ImportedMaterial[] = [];
  const assets: Asset[] = [];

  if (draft.runningHeaderEnabled && draft.runningHeader.trim()) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: ROLE_LABELS_RU.runningHeader,
      text: draft.runningHeader.trim(),
      roleHint: 'runningHeader',
    });
  }

  const sections = [...draft.sections].filter((s) => s.enabled).sort((a, b) => a.order - b.order);
  for (const section of sections) {
    if (section.kickerEnabled) pushText(materials, 'kicker', section.kicker, section);
    if (section.headingEnabled) pushText(materials, 'heading', section.heading, section);
    if (section.subheadingEnabled) pushText(materials, 'subheading', section.subheading, section);
    if (section.leadEnabled) pushText(materials, 'lead', section.lead, section);
    if (section.bodyEnabled) pushText(materials, 'body', section.body, section);
    for (const fact of section.facts) {
      if (fact.enabled) pushText(materials, 'fact', fact.text, section);
    }
    for (const quote of section.quotes) {
      if (quote.enabled) pushText(materials, 'quote', quote.text, section);
    }
    for (const photo of section.photos) pushPhoto(materials, assets, photo, section);
  }

  for (const photo of draft.loosePhotos) pushPhoto(materials, assets, photo);

  for (const note of draft.footnotes) {
    if (!note.enabled || !note.text.trim()) continue;
    materials.push({
      kind: 'text',
      id: note.id,
      name: ROLE_LABELS_RU.footnote,
      text: note.text.trim(),
      roleHint: 'footnote',
    });
  }

  if (draft.folioEnabled && draft.folio.trim()) {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: ROLE_LABELS_RU.folio,
      text: draft.folio.trim(),
      roleHint: 'folio',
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
  const sectionMap = new Map<string, ContentSection>();

  const ensureSection = (id?: string, title?: string): ContentSection => {
    if (id && sectionMap.has(id)) return sectionMap.get(id)!;
    if (!id) {
      let sec = draft.sections[0];
      if (!sec) {
        sec = createEmptySection(10, 'Блок 1');
        draft.sections = [sec];
      }
      sectionMap.set(sec.id, sec);
      return sec;
    }
    const sec = createEmptySection((sectionMap.size + 1) * 10, title ?? `Блок ${sectionMap.size + 1}`);
    sec.id = id;
    if (title) sec.title = title;
    sectionMap.set(id, sec);
    draft.sections = [...sectionMap.values()].sort((a, b) => a.order - b.order);
    return sec;
  };

  // Сбросим пустой блок по умолчанию, если появятся секции из материалов
  let seeded = false;

  for (const item of materials) {
    if (item.kind === 'text') {
      const role = item.roleHint ?? 'body';
      if (role === 'runningHeader') {
        draft.runningHeader = item.text;
        draft.runningHeaderEnabled = true;
        continue;
      }
      if (role === 'folio') {
        draft.folio = item.text;
        draft.folioEnabled = true;
        continue;
      }
      if (role === 'footnote') {
        draft.footnotes.push({ id: item.id, text: item.text, enabled: true });
        continue;
      }

      if (!seeded) {
        draft.sections = [];
        sectionMap.clear();
        seeded = true;
      }
      const section = ensureSection(item.sectionId, item.sectionTitle);

      if (role === 'kicker') {
        section.kicker = item.text;
        section.kickerEnabled = true;
      } else if (role === 'heading') {
        section.heading = item.text;
        section.headingEnabled = true;
      } else if (role === 'subheading') {
        section.subheading = item.text;
        section.subheadingEnabled = true;
      } else if (role === 'lead') {
        section.lead = item.text;
        section.leadEnabled = true;
      } else if (role === 'body') {
        section.body = section.body ? `${section.body}\n\n${item.text}` : item.text;
        section.bodyEnabled = true;
      } else if (role === 'fact') {
        section.facts.push({ id: item.id, text: item.text, enabled: true });
      } else if (role === 'quote') {
        section.quotes.push({ id: item.id, text: item.text, enabled: true });
      } else if (role === 'credit') {
        const photo = section.photos.find((p) => !p.credit.trim()) ?? draft.loosePhotos.find((p) => !p.credit.trim());
        if (photo) {
          photo.credit = item.text;
          photo.creditEnabled = true;
        }
      } else {
        section.body = section.body ? `${section.body}\n\n${item.text}` : item.text;
        section.bodyEnabled = true;
      }
      continue;
    }

    if (!seeded && item.sectionId) {
      draft.sections = [];
      sectionMap.clear();
      seeded = true;
    }

    const photo: StripPhoto = {
      id: item.id,
      name: item.name,
      width: item.width,
      height: item.height,
      sourceRef: item.sourceRef,
      dataUrl: item.dataUrl ?? assetById.get(item.id)?.dataUrl,
      caption: item.caption ?? '',
      captionEnabled: Boolean(item.caption?.trim()),
      credit: '',
      creditEnabled: false,
      enabled: true,
    };

    if (item.sectionId) {
      ensureSection(item.sectionId, item.sectionTitle).photos.push(photo);
    } else if (draft.sections[0] && seeded === false) {
      draft.sections[0].photos.push(photo);
    } else if (draft.sections.length === 1 && !item.sectionId) {
      draft.sections[0].photos.push(photo);
    } else {
      draft.loosePhotos.push(photo);
    }
  }

  if (!draft.sections.length) draft.sections = [createEmptySection(10, 'Блок 1')];
  return draft;
}

export function summarizeStripDraft(draft: StripDraft): {
  sections: number;
  hasHeading: boolean;
  hasBody: boolean;
  photos: number;
  totalChars: number;
  ready: boolean;
} {
  const sections = draft.sections.filter((s) => s.enabled);
  let photos = draft.loosePhotos.filter((p) => p.enabled).length;
  let totalChars = 0;
  let hasHeading = false;
  let hasBody = false;

  if (draft.runningHeaderEnabled) totalChars += countChars(draft.runningHeader);
  if (draft.folioEnabled) totalChars += countChars(draft.folio);
  for (const note of draft.footnotes) {
    if (note.enabled) totalChars += countChars(note.text);
  }

  for (const section of sections) {
    if (section.headingEnabled && section.heading.trim()) hasHeading = true;
    if (section.bodyEnabled && section.body.trim()) hasBody = true;
    photos += section.photos.filter((p) => p.enabled).length;
    if (section.kickerEnabled) totalChars += countChars(section.kicker);
    if (section.headingEnabled) totalChars += countChars(section.heading);
    if (section.subheadingEnabled) totalChars += countChars(section.subheading);
    if (section.leadEnabled) totalChars += countChars(section.lead);
    if (section.bodyEnabled) totalChars += countChars(section.body);
    for (const f of section.facts) if (f.enabled) totalChars += countChars(f.text);
    for (const q of section.quotes) if (q.enabled) totalChars += countChars(q.text);
    for (const p of section.photos) {
      if (!p.enabled) continue;
      if (p.captionEnabled) totalChars += countChars(p.caption);
      if (p.creditEnabled) totalChars += countChars(p.credit);
    }
  }

  return {
    sections: sections.length,
    hasHeading,
    hasBody,
    photos,
    totalChars,
    ready: hasHeading && hasBody && photos > 0,
  };
}

export type SelectionTextTarget =
  | 'kicker'
  | 'heading'
  | 'subheading'
  | 'lead'
  | 'body'
  | 'runningHeader'
  | 'folio';

export function assignSelectionToSection(
  draft: StripDraft,
  sectionId: string,
  target: SelectionTextTarget,
  texts: string[],
): StripDraft {
  const cleaned = texts.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) return draft;
  if (target === 'runningHeader') {
    return { ...draft, runningHeader: cleaned[0], runningHeaderEnabled: true };
  }
  if (target === 'folio') {
    return { ...draft, folio: cleaned[0], folioEnabled: true };
  }
  return {
    ...draft,
    sections: draft.sections.map((section) => {
      if (section.id !== sectionId) return section;
      const value = cleaned.join('\n\n');
      if (target === 'kicker') return { ...section, kicker: value, kickerEnabled: true };
      if (target === 'heading') return { ...section, heading: value, headingEnabled: true };
      if (target === 'subheading') return { ...section, subheading: value, subheadingEnabled: true };
      if (target === 'lead') return { ...section, lead: value, leadEnabled: true };
      return { ...section, body: value, bodyEnabled: true };
    }),
  };
}
