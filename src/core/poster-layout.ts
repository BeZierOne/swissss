import type {
  Asset,
  ContentBlock,
  DesignSystem,
  LayoutBlock,
  PageLayout,
  Rect,
} from './schema';
import { createId } from './schema';
import { contentBoxForPage } from './grid';
import type { TextMeasurer } from './typography';

export interface PosterSpreadInput {
  design: DesignSystem;
  leftPageIndex: number;
  rightPageIndex: number;
  chapterId: string;
  chapterTitle: string;
  image: ContentBlock;
  asset?: Asset;
  headline?: ContentBlock;
  caption?: ContentBlock;
  gridId: string;
  measurer: TextMeasurer;
  folioLeft: number;
  folioRight: number;
  runningHeaderText?: string;
}

export interface PosterSpreadResult {
  left: PageLayout;
  right: PageLayout;
  warnings: string[];
}

/**
 * Плакатный разворот: изображение на две полосы (левая/правая половины),
 * крупный заголовок на правой или поверх, подпись у внешнего края.
 * Bleed разрешён только для pageType=poster (валидация с allowOverlap/bleed отдельно).
 */
export async function buildPosterSpread(input: PosterSpreadInput): Promise<PosterSpreadResult> {
  const warnings: string[] = [];
  const { design } = input;
  const leftId = createId('page');
  const rightId = createId('page');

  const leftBox = contentBoxForPage(design, 'left');
  const rightBox = contentBoxForPage(design, 'right');
  const pageW = design.page.width;
  const pageH = design.page.height;

  // Изображение на весь разворот: левая полоса — левая половина, правая — правая.
  // Выход за рабочие поля (до края страницы) — осознанный bleed плаката.
  const imageLeft: Rect = { x: 0, y: 0, w: pageW, h: pageH };
  const imageRight: Rect = { x: 0, y: 0, w: pageW, h: pageH };
  const cropLeft = { x: 0, y: 0, w: 0.5, h: 1 };
  const cropRight = { x: 0.5, y: 0, w: 0.5, h: 1 };

  const leftBlocks: LayoutBlock[] = [
    {
      id: createId('lb'),
      contentId: input.image.id,
      pageId: leftId,
      rect: imageLeft,
      styleId: 'image',
      imageCrop: cropLeft,
      sectionId: input.image.sectionId,
    },
  ];
  const rightBlocks: LayoutBlock[] = [
    {
      id: createId('lb'),
      contentId: input.image.id,
      pageId: rightId,
      rect: imageRight,
      styleId: 'image',
      imageCrop: cropRight,
      sectionId: input.image.sectionId,
    },
  ];

  if (input.headline?.text) {
    const style = design.typeStyles.heading ?? design.typeStyles.body;
    const headlineRect: Rect = {
      x: rightBox.x,
      y: rightBox.y + rightBox.h * 0.12,
      w: rightBox.w * 0.92,
      h: Math.min(rightBox.h * 0.35, style.lineHeight * 6),
    };
    const measured = await input.measurer([
      {
        id: 'poster-h',
        text: input.headline.text,
        width: headlineRect.w,
        style,
      },
    ]);
    headlineRect.h = Math.min(headlineRect.h, Math.max(style.lineHeight * 2, measured[0].height));
    rightBlocks.push({
      id: createId('lb'),
      contentId: input.headline.id,
      pageId: rightId,
      rect: headlineRect,
      styleId: 'heading',
      textRange: [0, input.headline.text.length],
      sectionId: input.headline.sectionId,
    });
  } else {
    warnings.push('Плакатный разворот без заголовка');
  }

  if (input.caption?.text) {
    const style = design.typeStyles.caption ?? design.typeStyles.body;
    const capRect: Rect = {
      x: leftBox.x,
      y: leftBox.y + leftBox.h - style.lineHeight * 3,
      w: leftBox.w * 0.7,
      h: style.lineHeight * 2.5,
    };
    leftBlocks.push({
      id: createId('lb'),
      contentId: input.caption.id,
      pageId: leftId,
      rect: capRect,
      styleId: 'caption',
      textRange: [0, input.caption.text.length],
      sectionId: input.caption.sectionId,
    });
  }

  // Folio на внешних углах
  const folioStyle = design.typeStyles.folio ?? design.typeStyles.caption;
  if (folioStyle) {
    leftBlocks.push({
      id: createId('lb'),
      contentId: `__folio_${input.folioLeft}`,
      pageId: leftId,
      rect: {
        x: leftBox.x,
        y: design.page.height - design.margins.bottom + 4,
        w: leftBox.w * 0.3,
        h: folioStyle.lineHeight,
      },
      styleId: 'folio',
      textRange: [0, String(input.folioLeft).length],
    });
    rightBlocks.push({
      id: createId('lb'),
      contentId: `__folio_${input.folioRight}`,
      pageId: rightId,
      rect: {
        x: rightBox.x + rightBox.w * 0.7,
        y: design.page.height - design.margins.bottom + 4,
        w: rightBox.w * 0.3,
        h: folioStyle.lineHeight,
      },
      styleId: 'folio',
      textRange: [0, String(input.folioRight).length],
    });
  }

  const left: PageLayout = {
    id: leftId,
    pageType: 'poster',
    pageIndex: input.leftPageIndex,
    side: 'left',
    gridId: input.gridId,
    blocks: leftBlocks,
    warnings: [],
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioLeft,
    exportName: `${pad(input.folioLeft)} — ${input.chapterTitle} · плакат · левая`,
  };
  const right: PageLayout = {
    id: rightId,
    pageType: 'poster',
    pageIndex: input.rightPageIndex,
    side: 'right',
    gridId: input.gridId,
    blocks: rightBlocks,
    warnings: [],
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    folioNumber: input.folioRight,
    exportName: `${pad(input.folioRight)} — ${input.chapterTitle} · плакат · правая`,
  };

  return { left, right, warnings };
}

function pad(n: number): string {
  return String(n).padStart(3, '0');
}
