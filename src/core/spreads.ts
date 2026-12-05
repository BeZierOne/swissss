import type { PageLayout, SpreadKind, SpreadLayout } from './schema';
import { createId } from './schema';

export interface PairSpreadsOptions {
  facingPages: boolean;
  /** Первая полоса главы — правая (verso пустой при необходимости). */
  chapterOpensOnRight?: boolean;
  kindForPage?: (page: PageLayout) => SpreadKind;
  labelForSpread?: (pages: PageLayout[], kind: SpreadKind) => string;
}

/**
 * Собирает логические развороты из последовательности полос.
 * При facingPages: нечётные индексы (0-based чётные после opener) — левые/правые.
 * Экспорт и preview используют эти связи; печатный спуск полос не моделируется.
 */
export function pairPagesIntoSpreads(
  pages: PageLayout[],
  options: PairSpreadsOptions,
): SpreadLayout[] {
  if (!pages.length) return [];

  if (!options.facingPages) {
    return pages.map((page) => ({
      id: createId('spr'),
      singlePageId: page.id,
      kind: options.kindForPage?.(page) ?? pageTypeToSpreadKind(page),
      chapterId: page.chapterId,
      label:
        options.labelForSpread?.([page], options.kindForPage?.(page) ?? 'editorial') ??
        page.exportName ??
        `Полоса ${page.pageIndex + 1}`,
    }));
  }

  const spreads: SpreadLayout[] = [];
  let i = 0;

  // Опционально: первая полоса справа — пустой левый разворот не создаём,
  // просто одиночная правая в развороте без left.
  if (options.chapterOpensOnRight && pages[0]) {
    const first = pages[0];
    const kind = options.kindForPage?.(first) ?? pageTypeToSpreadKind(first);
    spreads.push({
      id: createId('spr'),
      rightPageId: first.id,
      kind,
      chapterId: first.chapterId,
      label:
        options.labelForSpread?.([first], kind) ??
        first.exportName ??
        `Разворот · ${first.chapterTitle ?? 'начало'}`,
    });
    i = 1;
  }

  while (i < pages.length) {
    const left = pages[i];
    const right = pages[i + 1];
    if (right) {
      const kind =
        options.kindForPage?.(left) === 'poster' || options.kindForPage?.(right) === 'poster'
          ? 'poster'
          : options.kindForPage?.(left) ?? pageTypeToSpreadKind(left);
      spreads.push({
        id: createId('spr'),
        leftPageId: left.id,
        rightPageId: right.id,
        kind,
        chapterId: left.chapterId ?? right.chapterId,
        label:
          options.labelForSpread?.([left, right], kind) ??
          spreadLabel(left, right, kind),
      });
      i += 2;
    } else {
      const kind = options.kindForPage?.(left) ?? pageTypeToSpreadKind(left);
      // Неполная пара: правая или левая в зависимости от позиции
      const isRightSlot = spreads.length > 0 || options.chapterOpensOnRight;
      spreads.push({
        id: createId('spr'),
        ...(isRightSlot ? { rightPageId: left.id } : { leftPageId: left.id }),
        kind,
        chapterId: left.chapterId,
        label: options.labelForSpread?.([left], kind) ?? left.exportName ?? `Полоса ${left.pageIndex + 1}`,
      });
      i += 1;
    }
  }

  return spreads;
}

export function assignFacingSides(
  pages: PageLayout[],
  facingPages: boolean,
  chapterOpensOnRight = true,
): PageLayout[] {
  if (!facingPages) {
    return pages.map((p) => ({ ...p, side: 'single' as const }));
  }
  return pages.map((page, index) => {
    if (chapterOpensOnRight) {
      // 0 → right, 1 → left, 2 → right, ...
      const side = index % 2 === 0 ? 'right' : 'left';
      return { ...page, side };
    }
    const side = index % 2 === 0 ? 'left' : 'right';
    return { ...page, side };
  });
}

export function pageTypeToSpreadKind(page: PageLayout): SpreadKind {
  if (page.pageType === 'poster') return 'poster';
  if (page.pageType === 'cover') return 'cover';
  if (page.blocks.length === 0) return 'blank';
  return 'editorial';
}

function spreadLabel(left: PageLayout, right: PageLayout, kind: SpreadKind): string {
  const a = left.folioNumber ?? left.pageIndex + 1;
  const b = right.folioNumber ?? right.pageIndex + 1;
  const chapter = left.chapterTitle ?? right.chapterTitle;
  const kindRu =
    kind === 'poster' ? 'плакат' : kind === 'cover' ? 'обложка' : 'редакционный';
  return chapter
    ? `Разворот ${a}–${b} · ${chapter} · ${kindRu}`
    : `Разворот ${a}–${b} · ${kindRu}`;
}

export function findSpreadForPage(
  spreads: SpreadLayout[],
  pageId: string,
): SpreadLayout | undefined {
  return spreads.find(
    (s) => s.leftPageId === pageId || s.rightPageId === pageId || s.singlePageId === pageId,
  );
}

export function pagesOfSpread(
  spread: SpreadLayout,
  pages: PageLayout[],
): PageLayout[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const result: PageLayout[] = [];
  if (spread.singlePageId) {
    const p = byId.get(spread.singlePageId);
    if (p) result.push(p);
    return result;
  }
  if (spread.leftPageId) {
    const p = byId.get(spread.leftPageId);
    if (p) result.push(p);
  }
  if (spread.rightPageId) {
    const p = byId.get(spread.rightPageId);
    if (p) result.push(p);
  }
  return result;
}
