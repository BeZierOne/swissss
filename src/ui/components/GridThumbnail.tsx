import { buildGridGeometry } from '@core/grid';
import { resolveModularGrid, type ModularGridBlueprint } from '@core/modular-grid';
import type { DesignSystem } from '@core/schema';
import { cn } from '@/lib/utils';

interface GridThumbnailProps {
  blueprint: ModularGridBlueprint;
  pageWidth: number;
  pageHeight: number;
  baseline: number;
  selected?: boolean;
  onSelect?: () => void;
}

/** Миниатюра модульной сетки с подписью. */
export function GridThumbnail({
  blueprint,
  pageWidth,
  pageHeight,
  baseline,
  selected,
  onSelect,
}: GridThumbnailProps) {
  let design: DesignSystem | null = null;
  let geo = null as ReturnType<typeof buildGridGeometry> | null;
  let error: string | null = null;
  try {
    const resolved = resolveModularGrid({
      pageWidth,
      pageHeight,
      blueprint,
      baseline,
    });
    design = {
      page: { width: pageWidth, height: pageHeight, facingPages: false },
      margins: resolved.margins,
      gridCandidates: [resolved.spec],
      baseline: resolved.baseline,
      typeStyles: {},
      colors: { paper: '#f7f5f2', text: '#161616', heading: '#161616', accent: '#222' },
      rules: {
        minBodySize: 9,
        maxBodySize: 11,
        targetCharsPerLine: { min: 45, max: 75 },
        allowBleedForPageTypes: ['poster'],
        maxPosterSpreadsInARow: 1,
        minWidowLines: 2,
        minOrphanLines: 2,
        minBlockLinesBeforeBreak: 3,
      },
      pageTypes: ['editorial'],
    };
    geo = buildGridGeometry(design, resolved.spec, 'single');
  } catch (e) {
    error = e instanceof Error ? e.message : 'Ошибка сетки';
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex w-full flex-col gap-1 rounded-md border px-1.5 py-1.5 text-left transition-colors',
        selected
          ? 'border-foreground bg-muted'
          : 'border-border bg-background hover:border-foreground/40',
      )}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-sm bg-[#efece7]">
        {geo && design ? (
          <svg
            viewBox={`0 0 ${pageWidth} ${pageHeight}`}
            className="h-full w-full"
            aria-hidden
          >
            <rect x={0} y={0} width={pageWidth} height={pageHeight} fill="#f7f5f2" />
            <rect
              x={geo.contentBox.x}
              y={geo.contentBox.y}
              width={geo.contentBox.w}
              height={geo.contentBox.h}
              fill="none"
              stroke="#c45c4a"
              strokeWidth={pageWidth * 0.004}
              opacity={0.7}
            />
            {geo.cells.flatMap((row, ri) =>
              row.map((cell, ci) => (
                <rect
                  key={`${ri}-${ci}`}
                  x={cell.x}
                  y={cell.y}
                  width={cell.w}
                  height={cell.h}
                  fill="none"
                  stroke="#c45c4a"
                  strokeWidth={pageWidth * 0.0025}
                  opacity={0.45}
                />
              )),
            )}
          </svg>
        ) : (
          <div className="flex h-full items-center justify-center p-1 text-2xs text-muted-foreground">
            {error ?? '—'}
          </div>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p className="truncate text-2xs font-medium leading-tight">{blueprint.nameRu}</p>
        <p className="line-clamp-2 text-[10px] leading-snug text-muted-foreground">
          {blueprint.descriptionRu}
        </p>
      </div>
    </button>
  );
}
