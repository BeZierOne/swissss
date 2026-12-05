import { buildGridGeometry } from '@core/grid';
import type { BookProject, PageLayout } from '@core/schema';

interface PagePreviewProps {
  project: BookProject;
  page: PageLayout;
  className?: string;
  showGrid?: boolean;
}

/** Быстрое SVG-превью по LayoutBlock (не замена Figma exportAsync). */
export function PagePreview({ project, page, className, showGrid = false }: PagePreviewProps) {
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
      {showGrid ? <GridOverlay project={project} page={page} /> : null}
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

function GridOverlay({ project, page }: { project: BookProject; page: PageLayout }) {
  const spec =
    project.design.gridCandidates.find((g) => g.id === page.gridId) ??
    project.design.gridCandidates[0];
  if (!spec) return null;
  try {
    const geo = buildGridGeometry(project.design, spec, page.side);
    const stroke = project.design.colors.accent || '#c45c4a';
    return (
      <g opacity={0.35} pointerEvents="none">
        <rect
          x={geo.contentBox.x}
          y={geo.contentBox.y}
          width={geo.contentBox.w}
          height={geo.contentBox.h}
          fill="none"
          stroke={stroke}
          strokeWidth={0.6}
        />
        {geo.cells.flatMap((row, ri) =>
          row.map((cell, ci) => (
            <rect
              key={`g-${ri}-${ci}`}
              x={cell.x}
              y={cell.y}
              width={cell.w}
              height={cell.h}
              fill="none"
              stroke={stroke}
              strokeWidth={0.35}
            />
          )),
        )}
        {project.design.baseline.step > 0
          ? Array.from({
              length: Math.floor(geo.contentBox.h / project.design.baseline.step),
            }).map((_, i) => {
              const y =
                geo.contentBox.y +
                project.design.baseline.offset +
                (i + 1) * project.design.baseline.step;
              return (
                <line
                  key={`bl-${i}`}
                  x1={geo.contentBox.x}
                  y1={y}
                  x2={geo.contentBox.x + geo.contentBox.w}
                  y2={y}
                  stroke={stroke}
                  strokeWidth={0.2}
                  opacity={0.5}
                />
              );
            })
          : null}
      </g>
    );
  } catch {
    return null;
  }
}
