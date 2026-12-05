import { createId } from '../schema';
import {
  createEmptySection,
  createEmptyStripDraft,
  type ContentSection,
  type StripDraft,
} from '../strip-draft';
import type { MarkupResult, MarkupSection } from './schemas';

/** Превращает предложение разметки в новый StripDraft (фото сохраняются отдельно). */
export function markupToStripDraft(
  markup: MarkupResult,
  options?: { keepPhotosFrom?: StripDraft },
): StripDraft {
  const draft = createEmptyStripDraft();
  draft.sections = markup.sections.map((section, index) =>
    markupSectionToContent(section, (index + 1) * 10),
  );
  if (options?.keepPhotosFrom) {
    // Фото из исходного черновика — в loose, чтобы не потерять при замене блоков.
    draft.loosePhotos = [
      ...options.keepPhotosFrom.sections.flatMap((s) => s.photos),
      ...options.keepPhotosFrom.loosePhotos,
    ];
    draft.footnotes = options.keepPhotosFrom.footnotes;
    draft.runningHeader = options.keepPhotosFrom.runningHeader;
    draft.runningHeaderEnabled = options.keepPhotosFrom.runningHeaderEnabled;
    draft.folio = options.keepPhotosFrom.folio;
    draft.folioEnabled = options.keepPhotosFrom.folioEnabled;
  }
  return draft;
}

function markupSectionToContent(section: MarkupSection, order: number): ContentSection {
  const base = createEmptySection(order, section.title);
  const heading = section.heading?.trim() || section.title;
  const body = section.body?.trim() ?? '';
  return {
    ...base,
    id: createId('sec'),
    kicker: section.kicker?.trim() ?? '',
    kickerEnabled: Boolean(section.kicker?.trim()),
    heading,
    headingEnabled: Boolean(heading),
    subheading: section.subheading?.trim() ?? '',
    subheadingEnabled: Boolean(section.subheading?.trim()),
    lead: section.lead?.trim() ?? '',
    leadEnabled: Boolean(section.lead?.trim()),
    body,
    bodyEnabled: Boolean(body),
    facts: (section.facts ?? [])
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ id: createId('fact'), text, enabled: true })),
    quotes: (section.quotes ?? [])
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ id: createId('quote'), text, enabled: true })),
    photos: [],
  };
}

/** Мягкая подсказка сортировки: не меняет score движка. */
export function sortVersionsWithLlmHint<T extends { id: string; score: { total: number } }>(
  versions: T[],
  llmScores: Record<string, number | undefined>,
  weight = 0.08,
): T[] {
  return [...versions].sort((a, b) => {
    const aHint = llmScores[a.id];
    const bHint = llmScores[b.id];
    const aTotal = a.score.total + (typeof aHint === 'number' ? aHint * weight : 0);
    const bTotal = b.score.total + (typeof bHint === 'number' ? bHint * weight : 0);
    return bTotal - aTotal;
  });
}
