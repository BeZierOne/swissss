import type { ContentSection, StripDraft, StripPhoto } from '../strip-draft';

export function markupSystemPrompt(): string {
  // Короче: схема уже в response_format.json_schema.
  return 'Редактор вёрстки. Разбей текст на блоки (kicker/heading/subheading/lead/body/facts/quotes). Не выдумывай. JSON.';
}

export function contentCheckSystemPrompt(): string {
  return 'Корректор. Мусор, обрывы, опечатки, несоответствие подписей. Только замечания. JSON.';
}

export function critiqueSystemPrompt(): string {
  return 'Критик вёрстки (Бокман). Перегруз/пустоты/читаемость/композиция. Без координат. JSON.';
}

export function draftToCheckPayload(draft: StripDraft): string {
  const sections = [...draft.sections]
    .sort((a, b) => a.order - b.order)
    .filter((s) => s.enabled)
    .map((s) => serializeSection(s));
  const loose = draft.loosePhotos.filter((p) => p.enabled).map(serializePhoto);
  // Компактный JSON — меньше prompt_tokens.
  return JSON.stringify({
    sections,
    loosePhotos: loose.length ? loose : undefined,
    footnotes: draft.footnotes.filter((f) => f.enabled).map((f) => ({ id: f.id, text: f.text })),
    runningHeader: draft.runningHeaderEnabled ? draft.runningHeader : undefined,
  });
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
