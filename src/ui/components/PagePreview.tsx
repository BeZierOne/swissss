import type { BookProject, PageLayout } from '@core/schema';

interface PagePreviewProps {
  project: BookProject;
  page: PageLayout;
  className?: string;
}

/** Быстрое SVG-превью по LayoutBlock (не замена Figma exportAsync). */
export function PagePreview({ project, page, className }: PagePreviewProps) {
  const { width, height } = project.design.page;
  const paper = project.design.colors.paper;
  const ink = project.design.colors.text;
  const headingInk = project.design.colors.heading ?? ink;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label={`Превью полосы ${page.pageIndex + 1}`}
    >
      <rect x={0} y={0} width={width} height={height} fill={paper} />
      {page.blocks.map((block) => {
        const content = project.chapters
          .flatMap((c) => c.blocks)
          .find((b) => b.id === block.contentId);
        if (block.styleId === 'image' || content?.role === 'image') {
          const asset = project.assets.find((a) => a.id === content?.assetId || a.id === block.contentId);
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
    </svg>
  );
}
