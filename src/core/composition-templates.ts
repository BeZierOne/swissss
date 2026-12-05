/**
 * Композиционные шаблоны швейцарской вёрстки.
 * Регионы задаются в логической сетке и масштабируются на фактические колонки/ряды.
 */

export type TemplateRegionRole =
  | 'heading'
  | 'body'
  | 'image'
  | 'caption'
  | 'fact'
  | 'quote'
  | 'air';

export interface TemplateRegion {
  role: TemplateRegionRole;
  /** Полуоткрытые границы в логической сетке [c0, c1) × [r0, r1). */
  c0: number;
  c1: number;
  r0: number;
  r1: number;
  /** Для image: подогнать высоту под пропорции кадра (целое число рядов). */
  fitAspect?: boolean;
}

export interface CompositionTemplate {
  id: string;
  nameRu: string;
  descriptionRu: string;
  logicalCols: number;
  logicalRows: number;
  /** Минимум колонок фактической сетки. */
  minColumns: number;
  minRows: number;
  /** Требования к составу контента. */
  needs: {
    heading?: boolean;
    body?: boolean;
    imagesMin?: number;
    imagesMax?: number;
    fact?: boolean;
    quote?: boolean;
  };
  regions: TemplateRegion[];
}

/** Каталог шаблонов в духе швейцарской модульной вёрстки. */
export const COMPOSITION_TEMPLATES: CompositionTemplate[] = [
  {
    id: 'heading-top-body-cols',
    nameRu: 'Заголовок сверху · колонки текста',
    descriptionRu: 'Заголовок на верхних модулях, 2–3 колонки набора ниже.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 2,
    minRows: 4,
    needs: { heading: true, body: true, imagesMax: 0 },
    regions: [
      { role: 'heading', c0: 0, c1: 6, r0: 0, r1: 1 },
      { role: 'body', c0: 0, c1: 2, r0: 1, r1: 8 },
      { role: 'body', c0: 2, c1: 4, r0: 1, r1: 8 },
      { role: 'body', c0: 4, c1: 6, r0: 1, r1: 8 },
    ],
  },
  {
    id: 'heading-top-two-cols',
    nameRu: 'Заголовок · две колонки',
    descriptionRu: 'Классическая текстовая полоса: заголовок и две колонки.',
    logicalCols: 4,
    logicalRows: 6,
    minColumns: 2,
    minRows: 3,
    needs: { heading: true, body: true, imagesMax: 0 },
    regions: [
      { role: 'heading', c0: 0, c1: 4, r0: 0, r1: 1 },
      { role: 'body', c0: 0, c1: 2, r0: 1, r1: 6 },
      { role: 'body', c0: 2, c1: 4, r0: 1, r1: 6 },
    ],
  },
  {
    id: 'photo-two-thirds-right',
    nameRu: 'Фото на ⅔ справа',
    descriptionRu: 'Крупное фото справа, узкая колонка заголовка и текста слева.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'heading', c0: 0, c1: 2, r0: 0, r1: 2 },
      { role: 'body', c0: 0, c1: 2, r0: 2, r1: 8 },
      { role: 'image', c0: 2, c1: 6, r0: 0, r1: 7, fitAspect: true },
      { role: 'caption', c0: 2, c1: 6, r0: 7, r1: 8 },
    ],
  },
  {
    id: 'photo-two-thirds-left',
    nameRu: 'Фото на ⅔ слева',
    descriptionRu: 'Зеркало: фото слева, узкая текстовая колонка справа.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'image', c0: 0, c1: 4, r0: 0, r1: 7, fitAspect: true },
      { role: 'caption', c0: 0, c1: 4, r0: 7, r1: 8 },
      { role: 'heading', c0: 4, c1: 6, r0: 0, r1: 2 },
      { role: 'body', c0: 4, c1: 6, r0: 2, r1: 8 },
    ],
  },
  {
    id: 'photo-full-text-below',
    nameRu: 'Фото на всю ширину · текст ниже',
    descriptionRu: 'Горизонтальная доминанта: фото сверху, набор в колонках под ним.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 2,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'heading', c0: 0, c1: 6, r0: 0, r1: 1 },
      { role: 'image', c0: 0, c1: 6, r0: 1, r1: 5, fitAspect: true },
      { role: 'caption', c0: 0, c1: 6, r0: 5, r1: 6 },
      { role: 'body', c0: 0, c1: 3, r0: 6, r1: 8 },
      { role: 'body', c0: 3, c1: 6, r0: 6, r1: 8 },
    ],
  },
  {
    id: 'asymmetric-air',
    nameRu: 'Асимметрия с воздухом',
    descriptionRu: 'Пустые модули слева сверху; контент смещён — ритм и воздух.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'air', c0: 0, c1: 2, r0: 0, r1: 3 },
      { role: 'heading', c0: 2, c1: 6, r0: 0, r1: 1 },
      { role: 'image', c0: 2, c1: 6, r0: 1, r1: 5, fitAspect: true },
      { role: 'caption', c0: 2, c1: 6, r0: 5, r1: 6 },
      { role: 'body', c0: 0, c1: 4, r0: 6, r1: 8 },
      { role: 'air', c0: 4, c1: 6, r0: 6, r1: 8 },
    ],
  },
  {
    id: 'heading-left-rail',
    nameRu: 'Левая колонка заголовков',
    descriptionRu: 'Заголовок в узкой левой колонке на всю высоту; текст и фото справа.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'heading', c0: 0, c1: 2, r0: 0, r1: 8 },
      { role: 'image', c0: 2, c1: 6, r0: 0, r1: 5, fitAspect: true },
      { role: 'caption', c0: 2, c1: 6, r0: 5, r1: 6 },
      { role: 'body', c0: 2, c1: 6, r0: 6, r1: 8 },
    ],
  },
  {
    id: 'fact-sidebar',
    nameRu: 'Фактоид в боковой колонке',
    descriptionRu: 'Текст в двух колонках, фактоид и фото в третьей.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1, fact: true },
    regions: [
      { role: 'heading', c0: 0, c1: 4, r0: 0, r1: 1 },
      { role: 'body', c0: 0, c1: 2, r0: 1, r1: 8 },
      { role: 'body', c0: 2, c1: 4, r0: 1, r1: 8 },
      { role: 'fact', c0: 4, c1: 6, r0: 0, r1: 2 },
      { role: 'image', c0: 4, c1: 6, r0: 2, r1: 7, fitAspect: true },
      { role: 'caption', c0: 4, c1: 6, r0: 7, r1: 8 },
    ],
  },
  {
    id: 'quote-interrupt',
    nameRu: 'Цитата-врезка',
    descriptionRu: 'Заголовок, цитата на два модуля, текст и фото ниже.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 2,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 1, imagesMax: 1, quote: true },
    regions: [
      { role: 'heading', c0: 0, c1: 6, r0: 0, r1: 1 },
      { role: 'quote', c0: 0, c1: 4, r0: 1, r1: 3 },
      { role: 'air', c0: 4, c1: 6, r0: 1, r1: 3 },
      { role: 'body', c0: 0, c1: 3, r0: 3, r1: 8 },
      { role: 'image', c0: 3, c1: 6, r0: 3, r1: 7, fitAspect: true },
      { role: 'caption', c0: 3, c1: 6, r0: 7, r1: 8 },
    ],
  },
  {
    id: 'gallery-two',
    nameRu: 'Два фото с подписями',
    descriptionRu: 'Два фото в ряд (или столбик), подписи у своих кадров, текст снизу.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 2,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 2, imagesMax: 2 },
    regions: [
      { role: 'heading', c0: 0, c1: 6, r0: 0, r1: 1 },
      { role: 'image', c0: 0, c1: 3, r0: 1, r1: 5, fitAspect: true },
      { role: 'caption', c0: 0, c1: 3, r0: 5, r1: 6 },
      { role: 'image', c0: 3, c1: 6, r0: 1, r1: 5, fitAspect: true },
      { role: 'caption', c0: 3, c1: 6, r0: 5, r1: 6 },
      { role: 'body', c0: 0, c1: 6, r0: 6, r1: 8 },
    ],
  },
  {
    id: 'gallery-three',
    nameRu: 'Три фото',
    descriptionRu: 'Три кадра по колонкам с подписями; короткий текст сверху.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 3,
    minRows: 4,
    needs: { heading: true, body: true, imagesMin: 3, imagesMax: 3 },
    regions: [
      { role: 'heading', c0: 0, c1: 6, r0: 0, r1: 1 },
      { role: 'body', c0: 0, c1: 6, r0: 1, r1: 2 },
      { role: 'image', c0: 0, c1: 2, r0: 2, r1: 6, fitAspect: true },
      { role: 'caption', c0: 0, c1: 2, r0: 6, r1: 7 },
      { role: 'image', c0: 2, c1: 4, r0: 2, r1: 6, fitAspect: true },
      { role: 'caption', c0: 2, c1: 4, r0: 6, r1: 7 },
      { role: 'image', c0: 4, c1: 6, r0: 2, r1: 6, fitAspect: true },
      { role: 'caption', c0: 4, c1: 6, r0: 6, r1: 7 },
      { role: 'air', c0: 0, c1: 6, r0: 7, r1: 8 },
    ],
  },
  {
    id: 'text-only-continuation',
    nameRu: 'Продолжение текста',
    descriptionRu: 'Полоса без заголовка: набор в колонках (хвост пагинации).',
    logicalCols: 4,
    logicalRows: 6,
    minColumns: 2,
    minRows: 3,
    needs: { body: true, imagesMax: 0 },
    regions: [
      { role: 'body', c0: 0, c1: 2, r0: 0, r1: 6 },
      { role: 'body', c0: 2, c1: 4, r0: 0, r1: 6 },
    ],
  },
  {
    id: 'photo-led-continuation',
    nameRu: 'Фото + продолжение текста',
    descriptionRu: 'Продолжение: фото и колонка текста без повторного заголовка.',
    logicalCols: 6,
    logicalRows: 8,
    minColumns: 2,
    minRows: 3,
    needs: { body: true, imagesMin: 1, imagesMax: 1 },
    regions: [
      { role: 'image', c0: 0, c1: 4, r0: 0, r1: 7, fitAspect: true },
      { role: 'caption', c0: 0, c1: 4, r0: 7, r1: 8 },
      { role: 'body', c0: 4, c1: 6, r0: 0, r1: 8 },
    ],
  },
];

export interface ContentInventory {
  hasHeading: boolean;
  hasBody: boolean;
  imageCount: number;
  hasFact: boolean;
  hasQuote: boolean;
  includeSectionHead: boolean;
}

export function inventoryFromFlags(flags: ContentInventory): ContentInventory {
  return flags;
}

/** Шаблоны, подходящие под состав и сетку. */
export function selectTemplates(
  inventory: ContentInventory,
  columns: number,
  rows: number,
): CompositionTemplate[] {
  const imageCount = inventory.includeSectionHead
    ? inventory.imageCount
    : Math.min(inventory.imageCount, 1);

  return COMPOSITION_TEMPLATES.filter((t) => {
    if (columns < t.minColumns || rows < t.minRows) return false;
    const n = t.needs;
    if (n.heading && (!inventory.hasHeading || !inventory.includeSectionHead)) return false;
    if (!n.heading && inventory.includeSectionHead && inventory.hasHeading) {
      // шаблон продолжения — только без головы секции
      if (t.id.includes('continuation') === false && n.imagesMax === 0 && !n.heading) {
        /* ok */
      }
    }
    if (t.id.includes('continuation') && inventory.includeSectionHead) return false;
    if (!t.id.includes('continuation') && !inventory.includeSectionHead && n.heading) return false;
    if (n.body && !inventory.hasBody) return false;
    if (n.fact && !inventory.hasFact) return false;
    if (n.quote && !inventory.hasQuote) return false;
    const minImg = n.imagesMin ?? 0;
    const maxImg = n.imagesMax ?? 99;
    if (imageCount < minImg || imageCount > maxImg) return false;
    return true;
  });
}

/** Масштабирует логический индекс в фактический (округление). */
export function mapLogicalIndex(logical: number, logicalMax: number, actualMax: number): number {
  if (logicalMax <= 0 || actualMax <= 0) return 0;
  return Math.round((logical / logicalMax) * actualMax);
}

/** Полуоткрытый диапазон [lo, hi) логической оси → фактический. */
export function mapLogicalRange(
  logical0: number,
  logical1: number,
  logicalMax: number,
  actualMax: number,
): [number, number] {
  if (logicalMax <= 0 || actualMax <= 0) return [0, Math.max(1, actualMax)];
  let start = Math.floor((logical0 / logicalMax) * actualMax);
  let end = Math.ceil((logical1 / logicalMax) * actualMax);
  start = clamp(start, 0, actualMax - 1);
  end = clamp(end, start + 1, actualMax);
  return [start, end];
}

export interface ResolvedModuleRegion {
  role: TemplateRegionRole;
  colStart: number;
  colEnd: number;
  rowStart: number;
  rowEnd: number;
  fitAspect?: boolean;
  /** Индекс среди регионов той же роли (для нескольких фото/колонок). */
  roleIndex: number;
}

/** Разрешает шаблон на фактическую сетку внутри рабочего диапазона рядов. */
export function resolveTemplateRegions(
  template: CompositionTemplate,
  columns: number,
  workRowStart: number,
  workRowEnd: number,
): ResolvedModuleRegion[] {
  const workRows = Math.max(1, workRowEnd - workRowStart);
  const roleCounters: Partial<Record<TemplateRegionRole, number>> = {};
  const out: ResolvedModuleRegion[] = [];
  // Занятость модулей (кроме air) — чтобы не ставить регионы друг на друга
  const occupied: boolean[][] = Array.from({ length: workRows }, () =>
    Array.from({ length: columns }, () => false),
  );

  for (const region of template.regions) {
    if (region.role === 'air') {
      // air только резервирует место
      const [c0, c1] = mapLogicalRange(region.c0, region.c1, template.logicalCols, columns);
      const [r0, r1] = mapLogicalRange(region.r0, region.r1, template.logicalRows, workRows);
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) occupied[r][c] = true;
      }
      continue;
    }

    let [colStart, colEnd] = mapLogicalRange(
      region.c0,
      region.c1,
      template.logicalCols,
      columns,
    );
    let [relR0, relR1] = mapLogicalRange(region.r0, region.r1, template.logicalRows, workRows);

    // Сжимаем регион, если модули уже заняты
    const free = findFreeSubrect(occupied, colStart, colEnd, relR0, relR1);
    if (!free) continue;
    colStart = free.c0;
    colEnd = free.c1;
    relR0 = free.r0;
    relR1 = free.r1;

    for (let r = relR0; r < relR1; r++) {
      for (let c = colStart; c < colEnd; c++) occupied[r][c] = true;
    }

    const rowStart = workRowStart + relR0;
    const rowEnd = workRowStart + relR1;
    const idx = roleCounters[region.role] ?? 0;
    roleCounters[region.role] = idx + 1;

    out.push({
      role: region.role,
      colStart,
      colEnd,
      rowStart,
      rowEnd,
      fitAspect: region.fitAspect,
      roleIndex: idx,
    });
  }
  return out;
}

/** Ищет наибольший свободный подпрямоугольник внутри запрошенного. */
function findFreeSubrect(
  occupied: boolean[][],
  c0: number,
  c1: number,
  r0: number,
  r1: number,
): { c0: number; c1: number; r0: number; r1: number } | null {
  const rows = occupied.length;
  const cols = occupied[0]?.length ?? 0;
  c0 = clamp(c0, 0, cols - 1);
  c1 = clamp(c1, c0 + 1, cols);
  r0 = clamp(r0, 0, rows - 1);
  r1 = clamp(r1, r0 + 1, rows);

  // Если полностью свободно — ок
  let blocked = false;
  for (let r = r0; r < r1 && !blocked; r++) {
    for (let c = c0; c < c1; c++) {
      if (occupied[r][c]) {
        blocked = true;
        break;
      }
    }
  }
  if (!blocked) return { c0, c1, r0, r1 };

  // Ищем первую свободную строку внутри диапазона и наращиваем
  for (let startR = r0; startR < r1; startR++) {
    for (let startC = c0; startC < c1; startC++) {
      if (occupied[startR][startC]) continue;
      let endC = startC + 1;
      while (endC < c1 && !occupied[startR][endC]) endC += 1;
      let endR = startR + 1;
      outer: while (endR < r1) {
        for (let c = startC; c < endC; c++) {
          if (occupied[endR][c]) break outer;
        }
        endR += 1;
      }
      if (endC > startC && endR > startR) {
        return { c0: startC, c1: endC, r0: startR, r1: endR };
      }
    }
  }
  return null;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
