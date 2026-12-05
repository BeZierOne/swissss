import type { ContentSection, StripDraft, StripPhoto } from '../strip-draft';

export function markupSystemPrompt(): string {
  return [
    'Ты — редактор русской вёрстки. Разбей сплошной текст на смысловые блоки.',
    'Найди заголовки, подзаголовки, рубрики (kicker), лиды, цитаты, фактоиды.',
    'Не выдумывай факты и не переписывай смысл. Текст тела сохраняй близко к оригиналу.',
    'Ответ — строго JSON по схеме: { "sections": [ { "title", "kicker", "heading", "subheading", "lead", "body", "facts": string[], "quotes": string[] } ] }.',
  ].join(' ');
}

export function contentCheckSystemPrompt(): string {
  return [
    'Ты — корректор редакционных материалов.',
    'Ищи мусорный текст, обрезанные фразы, опечатки, бессмыслицу, несоответствие подписей фото содержанию.',
    'Не предлагай переписать всё подряд — только конкретные замечания.',
    'Ответ — строго JSON: { "summary": string, "issues": [ { "severity": "error"|"warning"|"info", "code": string, "message": string, "sectionId"?, "sectionTitle"?, "field"?, "photoId"? } ] }.',
  ].join(' ');
}

export function critiqueSystemPrompt(): string {
  return [
    'Ты — критик редакционной вёрстки (швейцарская школа / Бокман).',
    'Оцени перегруз, пустоты, читаемость, композицию. Не предлагай координаты или удаление контента.',
    'Если есть описание раскладки и/или изображение превью — опирайся на них.',
    'Ответ — строго JSON: { "score": number 0..1, "summary": string, "issues": [ { "severity", "category": "overload"|"emptiness"|"readability"|"composition"|"other", "message" } ] }.',
  ].join(' ');
}

export function draftToCheckPayload(draft: StripDraft): string {
  const sections = [...draft.sections]
    .sort((a, b) => a.order - b.order)
    .filter((s) => s.enabled)
    .map((s) => serializeSection(s));
  const loose = draft.loosePhotos.filter((p) => p.enabled).map(serializePhoto);
  return JSON.stringify(
    {
      sections,
      loosePhotos: loose,
      footnotes: draft.footnotes.filter((f) => f.enabled).map((f) => ({ id: f.id, text: f.text })),
      runningHeader: draft.runningHeaderEnabled ? draft.runningHeader : undefined,
    },
    null,
    2,
  );
}

function serializeSection(section: ContentSection) {
  return {
    id: section.id,
    title: section.title,
    kicker: section.kickerEnabled ? section.kicker : undefined,
    heading: section.headingEnabled ? section.heading : undefined,
    subheading: section.subheadingEnabled ? section.subheading : undefined,
    lead: section.leadEnabled ? section.lead : undefined,
    body: section.bodyEnabled ? section.body : undefined,
    facts: section.facts.filter((f) => f.enabled).map((f) => ({ id: f.id, text: f.text })),
    quotes: section.quotes.filter((q) => q.enabled).map((q) => ({ id: q.id, text: q.text })),
    photos: section.photos.filter((p) => p.enabled).map(serializePhoto),
  };
}

function serializePhoto(photo: StripPhoto) {
  return {
    id: photo.id,
    name: photo.name,
    caption: photo.captionEnabled ? photo.caption : undefined,
    credit: photo.creditEnabled ? photo.credit : undefined,
  };
}

export function layoutDescription(input: {
  label?: string;
  pageCount: number;
  spreadCount: number;
  engineScore: number;
  pageSummaries: string[];
}): string {
  return [
    `Вариант: ${input.label ?? 'без названия'}`,
    `Полос: ${input.pageCount}, разворотов: ${input.spreadCount}`,
    `Оценка движка (0..1): ${input.engineScore.toFixed(3)}`,
    'Кратко по полосам:',
    ...input.pageSummaries.map((line, i) => `${i + 1}. ${line}`),
  ].join('\n');
}
