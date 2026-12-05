import type { CompositionRules, TypeStyle } from './schema';
import type { TextMeasurer } from './typography';
import { fitTextRange, snapToWordBoundary } from './typography';

export interface BreakRules {
  minWidowLines: number;
  minOrphanLines: number;
  minBlockLinesBeforeBreak: number;
}

export function breakRulesFromComposition(rules: CompositionRules): BreakRules {
  return {
    minWidowLines: rules.minWidowLines ?? 2,
    minOrphanLines: rules.minOrphanLines ?? 2,
    minBlockLinesBeforeBreak: rules.minBlockLinesBeforeBreak ?? 3,
  };
}

/** Оценка числа строк по измеренной высоте. */
export function estimateLineCount(height: number, lineHeight: number): number {
  if (lineHeight <= 0) return 1;
  return Math.max(1, Math.round(height / lineHeight));
}

/**
 * Подгоняет диапазон текста с учётом висячих строк и минимальной высоты блока.
 * Если в доступную высоту нельзя уместить minBlockLinesBeforeBreak строк,
 * возвращает пустой диапазон (блок переносится целиком).
 */
export async function fitTextRangeWithBreakRules(
  text: string,
  width: number,
  style: TypeStyle,
  maxHeight: number,
  measure: TextMeasurer,
  rules: BreakRules,
): Promise<{ range: [number, number]; deferred: boolean; heuristic: true }> {
  const minHeight = style.lineHeight * rules.minBlockLinesBeforeBreak;
  if (maxHeight + 0.01 < minHeight) {
    return { range: [0, 0], deferred: true, heuristic: true };
  }

  const [start, end] = await fitTextRange(text, width, style, maxHeight, measure);
  if (end <= start) {
    return { range: [0, 0], deferred: true, heuristic: true };
  }
  if (end >= text.length) {
    return { range: [start, end], deferred: false, heuristic: true };
  }

  const placedSlice = text.slice(start, end);
  const remainingSlice = text.slice(end);
  const [placedMeasure, remainMeasure] = await measure([
    { id: 'placed', text: placedSlice, width, style },
    { id: 'remain', text: remainingSlice, width, style },
  ]);
  let placedLines = estimateLineCount(placedMeasure.height, style.lineHeight);
  let remainLines = estimateLineCount(remainMeasure.height, style.lineHeight);

  // Висячая строка в конце полосы: слишком мало строк до переноса
  if (placedLines < rules.minWidowLines) {
    return { range: [0, 0], deferred: true, heuristic: true };
  }

  // Сирота: на следующую полосу уходит меньше minOrphanLines
  if (remainLines < rules.minOrphanLines) {
    // Пытаемся уместить остаток на текущей полосе
    const full = await measure([{ id: 'full', text, width, style }]);
    if (full[0].height <= maxHeight) {
      return { range: [0, text.length], deferred: false, heuristic: true };
    }
    // Иначе откатываем cut так, чтобы на следующую ушло ≥ minOrphanLines
    // (оставляем на текущей меньше текста)
    const targetRemainLines = rules.minOrphanLines;
    let adjustedEnd = end;
    let lo = start;
    let hi = end;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const cut = snapToWordBoundary(text, mid);
      if (cut <= start) {
        hi = mid;
        continue;
      }
      const trialRemain = text.slice(cut);
      const trialPlaced = text.slice(start, cut);
      const measured = await measure([
        { id: 'tp', text: trialPlaced, width, style },
        { id: 'tr', text: trialRemain, width, style },
      ]);
      const rLines = estimateLineCount(measured[1].height, style.lineHeight);
      const pLines = estimateLineCount(measured[0].height, style.lineHeight);
      if (rLines >= targetRemainLines && pLines >= rules.minWidowLines) {
        adjustedEnd = cut;
        lo = mid + 1;
        placedLines = pLines;
        remainLines = rLines;
      } else {
        hi = mid;
      }
    }
    if (adjustedEnd <= start) {
      return { range: [0, 0], deferred: true, heuristic: true };
    }
    return { range: [start, adjustedEnd], deferred: false, heuristic: true };
  }

  return { range: [start, end], deferred: false, heuristic: true };
}

/** Колоночный поток: вместимость последовательности колонок сверху вниз. */
export async function fitTextAcrossColumns(
  text: string,
  columns: Array<{ width: number; height: number }>,
  style: TypeStyle,
  measure: TextMeasurer,
  rules: BreakRules,
): Promise<Array<{ columnIndex: number; range: [number, number] }>> {
  const placements: Array<{ columnIndex: number; range: [number, number] }> = [];
  let cursor = 0;
  for (let i = 0; i < columns.length; i++) {
    if (cursor >= text.length) break;
    const col = columns[i];
    const remaining = text.slice(cursor);
    const fitted = await fitTextRangeWithBreakRules(
      remaining,
      col.width,
      style,
      col.height,
      measure,
      i === columns.length - 1 ? rules : { ...rules, minOrphanLines: 1, minWidowLines: 1 },
    );
    if (fitted.deferred || fitted.range[1] <= fitted.range[0]) {
      if (i === 0) break;
      continue;
    }
    const absStart = cursor + fitted.range[0];
    const absEnd = cursor + fitted.range[1];
    placements.push({ columnIndex: i, range: [absStart, absEnd] });
    cursor = absEnd;
  }
  return placements;
}

export function remainingText(text: string, consumedEnd: number): string {
  return text.slice(Math.max(0, consumedEnd));
}
