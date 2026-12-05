import type { BookProject, PageLayout, SpreadLayout } from '@core/schema';
import { pagesOfSpread } from '@core/spreads';
import { PagePreview } from './PagePreview';

interface SpreadPreviewProps {
  project: BookProject;
  spread: SpreadLayout;
  pages: PageLayout[];
  className?: string;
  showGrid?: boolean;
}

/** Превью разворота: одна полоса или левая+правая. */
export function SpreadPreview({
  project,
  spread,
  pages,
  className,
  showGrid = false,
}: SpreadPreviewProps) {
  const spreadPages = pagesOfSpread(spread, pages);
  const facing = project.design.page.facingPages && !spread.singlePageId;

  if (!spreadPages.length) {
    return (
      <div
        className={`flex items-center justify-center bg-muted text-2xs text-muted-foreground ${className ?? ''}`}
      >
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
        showGrid={showGrid}
      />
    );
  }

  return (
    <div className={`flex h-full w-full items-stretch gap-1 ${className ?? ''}`}>
      {spreadPages.map((page) => (
        <PagePreview
          key={page.id}
          project={project}
          page={page}
          showGrid={showGrid}
          className="h-full min-w-0 flex-1"
        />
      ))}
    </div>
  );
}
