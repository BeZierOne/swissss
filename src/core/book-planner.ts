import type { Chapter, ContentBlock, DesignSystem, PageType } from './schema';

export interface PlannedSlot {
  id: string;
  kind: 'editorial' | 'chapter-opener' | 'poster' | 'photo-led';
  chapterId: string;
  chapterTitle: string;
  /** Индексы секций / блоков контента, которые планируется разместить. */
  sectionIds: string[];
  /** Для poster — id блока изображения. */
  posterImageId?: string;
  posterHeadlineId?: string;
}

export interface BookPlan {
  slots: PlannedSlot[];
  facingPages: boolean;
  chapterOpensOnRight: boolean;
  estimatedPages: number;
}

export interface SectionBundle {
  id: string;
  title: string;
  blocks: ContentBlock[];
  chapterId: string;
  chapterTitle: string;
}

/** Группирует блоки главы в смысловые секции. */
export function groupChapterSections(chapter: Chapter): SectionBundle[] {
  const map = new Map<string, SectionBundle>();
  const order: string[] = [];
  const LOOSE = '__loose__';

  for (const block of chapter.blocks) {
    if (
      block.role === 'runningHeader' ||
      block.role === 'folio' ||
      block.role === 'footnote'
    ) {
      continue;
    }
    // Все блоки без sectionId — в одну «свободную» секцию (не дробить по одному)
    const id = block.sectionId ?? LOOSE;
    if (!map.has(id)) {
      map.set(id, {
        id,
        title: block.sectionTitle ?? (block.sectionId ? 'Блок' : 'Материалы'),
        blocks: [],
        chapterId: chapter.id,
        chapterTitle: chapter.title,
      });
      order.push(id);
    }
    map.get(id)!.blocks.push(block);
  }

  const bundles = order.map((id) => map.get(id)!).filter((b) => b.blocks.length > 0);

  // Фото-only секции без текста — вливаем в первую текстовую
  const textBundles = bundles.filter((b) =>
    b.blocks.some((x) => x.role === 'heading' || x.role === 'body'),
  );
  const imageOnly = bundles.filter(
    (b) =>
      !b.blocks.some((x) => x.role === 'heading' || x.role === 'body') &&
      b.blocks.some((x) => x.role === 'image'),
  );
  if (textBundles.length && imageOnly.length) {
    for (const imgBundle of imageOnly) {
      textBundles[0].blocks.push(...imgBundle.blocks);
    }
    const imageOnlyIds = new Set(imageOnly.map((b) => b.id));
    return bundles.filter((b) => !imageOnlyIds.has(b.id));
  }

  return bundles;
}

/**
 * Строит план издания: opener → редакционные слоты по секциям,
 * плакатные развороты не чаще maxPosterSpreadsInARow и не подряд без контента.
 */
export function planBook(
  design: DesignSystem,
  chapters: Chapter[],
  options?: {
    preferPoster?: boolean;
    chapterOpensOnRight?: boolean;
  },
): BookPlan {
  const facingPages = design.page.facingPages;
  const chapterOpensOnRight = options?.chapterOpensOnRight ?? facingPages;
  const maxPosterRow = design.rules.maxPosterSpreadsInARow ?? 1;
  const slots: PlannedSlot[] = [];
  let postersInRow = 0;
  let slotIndex = 0;

  for (const chapter of chapters) {
    const sections = groupChapterSections(chapter);
    if (!sections.length) continue;

    const first = sections[0];
    slots.push({
      id: `slot_${slotIndex++}`,
      kind: 'chapter-opener',
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      sectionIds: [first.id],
    });
    postersInRow = 0;

    for (let s = 1; s < sections.length; s++) {
      const section = sections[s];
      const images = section.blocks.filter((b) => b.role === 'image');
      const body = section.blocks.find((b) => b.role === 'body' && b.text?.trim());
      const heading = section.blocks.find((b) => b.role === 'heading' && b.text?.trim());
      const bodyLen = body?.text?.length ?? 0;
      const wantPoster =
        facingPages &&
        Boolean(options?.preferPoster !== false) &&
        images.length > 0 &&
        bodyLen < 400 &&
        postersInRow < maxPosterRow;

      if (wantPoster && images[0]) {
        slots.push({
          id: `slot_${slotIndex++}`,
          kind: 'poster',
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          sectionIds: [section.id],
          posterImageId: images[0].id,
          posterHeadlineId: heading?.id,
        });
        postersInRow += 1;
      } else {
        const photoLed = images.length > 0 && bodyLen < 800;
        slots.push({
          id: `slot_${slotIndex++}`,
          kind: photoLed ? 'photo-led' : 'editorial',
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          sectionIds: [section.id],
        });
        postersInRow = 0;
      }
    }
  }

  // Грубая оценка: poster = 2 полосы, остальные ≈1–3 по объёму (уточняется пагинацией)
  let estimated = 0;
  for (const slot of slots) {
    if (slot.kind === 'poster') estimated += 2;
    else estimated += 1;
  }
  if (facingPages && chapterOpensOnRight && estimated % 2 === 0) {
    // opener справа не добавляет пустую в оценку содержимого
  }

  return {
    slots,
    facingPages,
    chapterOpensOnRight,
    estimatedPages: Math.max(1, estimated),
  };
}

export function slotToPageType(kind: PlannedSlot['kind']): PageType {
  switch (kind) {
    case 'chapter-opener':
      return 'chapter-opener';
    case 'poster':
      return 'poster';
    case 'photo-led':
      return 'photo-led';
    default:
      return 'editorial';
  }
}
