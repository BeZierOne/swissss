import type { BookProject, PageLayout, SpreadLayout } from '@core/schema';
import { pagesOfSpread } from '@core/spreads';
import { PagePreview } from './PagePreview';

interface SpreadPreviewProps {
  project: BookProject;
  spread: SpreadLayout;
  pages: PageLayout[];
  className?: string;
}

/** Превью разворота: одна полоса или левая+правая. */
export function SpreadPreview({ project, spread, pages, className }: SpreadPreviewProps) {
  const spreadPages = pagesOfSpread(spread, pages);
  const facing = project.design.page.facingPages && !spread.singlePageId;

  if (!spreadPages.length) {
    return (
      <div className={`flex items-center justify-center bg-muted text-2xs text-muted-foreground ${className ?? ''}`}>
        Пустой разворот
      </div>
    );
  }

  if (!facing || spreadPages.length === 1) {
    return (
      <PagePreview
        project={project}
        page={spreadPages[0]}
        className={className}
      />
    );
  }

  const gap = 8;
  const pageW = project.design.page.width;
  const pageH = project.design.page.height;
  const totalW = pageW * 2 + gap;

  return (
    <svg
      viewBox={`0 0 ${totalW} ${pageH}`}
      className={className}
      role="img"
      aria-label={spread.label ?? 'Разворот'}
    >
      {spreadPages.map((page, index) => {
        const offsetX = index * (pageW + gap);
        return (
          <g key={page.id} transform={`translate(${offsetX}, 0)`}>
            <PagePreviewInner project={project} page={page} />
          </g>
        );
      })}
      {/* Корешок */}
      <line
        x1={pageW + gap / 2}
        y1={0}
        x2={pageW + gap / 2}
        y2={pageH}
        stroke="currentColor"
        strokeOpacity={0.15}
        strokeWidth={1}
      />
    </svg>
  );
}

/** Внутренний рендер без корневого svg — для вложения в разворот. */
function PagePreviewInner({ project, page }: { project: BookProject; page: PageLayout }) {
  const { width, height } = project.design.page;
  const paper = project.design.colors.paper;
  const ink = project.design.colors.text;
  const headingInk = project.design.colors.heading ?? ink;

  return (
    <>
      <rect x={0} y={0} width={width} height={height} fill={paper} />
      {page.blocks.map((block) => {
        const content = project.chapters
          .flatMap((c) => c.blocks)
          .find((b) => b.id === block.contentId);
        if (block.styleId === 'image' || content?.role === 'image') {
          const asset = project.assets.find(
            (a) => a.id === content?.assetId || a.id === block.contentId,
          );
          if (asset?.dataUrl) {
            return (
              <image
                key={block.id}
                href={asset.dataUrl}
                x={block.rect.x}
                y={block.rect.y}
                width={block.rect.w}
                height={block.rect.h}
                preserveAspectRatio="xMidYMid slice"
              />
            );
          }
          return (
            <rect
              key={block.id}
              x={block.rect.x}
              y={block.rect.y}
              width={block.rect.w}
              height={block.rect.h}
              fill="#d0d0d0"
            />
          );
        }

        const full =
          content?.text ??
          (block.styleId === 'folio' && page.folioNumber != null
            ? String(page.folioNumber)
            : block.styleId === 'runningHeader'
              ? page.chapterTitle ?? project.title
              : '');
        const text = block.textRange ? full.slice(block.textRange[0], block.textRange[1]) : full;
        const style = block.styleId ? project.design.typeStyles[block.styleId] : undefined;
        const size = style?.size ?? 10;
        const headingRole =
          block.styleId === 'heading' ||
          block.styleId === 'subheading' ||
          block.styleId === 'kicker' ||
          block.styleId === 'fact' ||
          block.styleId === 'quote';
        return (
          <foreignObject
            key={block.id}
            x={block.rect.x}
            y={block.rect.y}
            width={block.rect.w}
            height={block.rect.h}
          >
            <div
              style={{
                color: headingRole ? headingInk : ink,
                fontSize: `${size}px`,
                lineHeight: `${style?.lineHeight ?? size * 1.3}px`,
                fontFamily: 'IBM Plex Sans, sans-serif',
                overflow: 'hidden',
                height: '100%',
                textAlign: style?.align === 'justify' ? 'justify' : style?.align ?? 'left',
                fontWeight:
                  block.styleId === 'heading' || block.styleId === 'fact'
                    ? 600
                    : block.styleId === 'subheading' || block.styleId === 'lead'
                      ? 500
                      : 400,
                fontStyle: block.styleId === 'quote' ? 'italic' : 'normal',
              }}
            >
              {text}
            </div>
          </foreignObject>
        );
      })}
    </>
  );
}
