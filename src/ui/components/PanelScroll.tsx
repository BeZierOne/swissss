import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Единая прокрутка панели плагина.
 * В iframe Figma Radix ScrollArea часто ломает wheel/высоту —
 * нативный overflow-y внутри flex-цепочки с min-h-0.
 * Не используем height:100% — только flex-1 + min-h-0, иначе контейнер
 * снова растягивается под контент и скролл пропадает.
 */
export function PanelScroll({
  children,
  className,
  contentClassName,
}: {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div
      className={cn(
        'plugin-panel-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-scroll',
        className,
      )}
    >
      <div className={cn('box-border px-3 py-3 pb-6', contentClassName)}>{children}</div>
    </div>
  );
}
