import type { TypeStyle } from './schema';

export interface TextMeasureRequest {
  id: string;
  text: string;
  width: number;
  style: TypeStyle;
}

export interface TextMeasureResult {
  id: string;
  height: number;
  usedFallback: boolean;
  approxLines?: number;
}

export type TextMeasurer = (requests: TextMeasureRequest[]) => Promise<TextMeasureResult[]>;

/** Эвристика высоты текста для юнит-тестов и UI без Figma. */
export function estimateTextHeight(text: string, width: number, style: TypeStyle): TextMeasureResult {
  const avgCharWidth = style.size * 0.52;
  const usableWidth = Math.max(style.size * 2, width);
  const words = text.trim().split(/\s+/).filter(Boolean);
  let lines = 0;
  let lineWidth = 0;

  if (words.length === 0) {
    return { id: 'est', height: style.lineHeight, usedFallback: true, approxLines: 1 };
  }

  for (const word of words) {
    const w = Math.max(avgCharWidth, [...word].length * avgCharWidth);
    if (lineWidth === 0) {
      lineWidth = w;
      lines = Math.max(1, lines);
      continue;
    }
    const space = avgCharWidth * 0.33;
    if (lineWidth + space + w <= usableWidth) {
      lineWidth += space + w;
    } else {
      lines += 1;
      lineWidth = w;
    }
  }

  const height = Math.max(style.lineHeight, lines * style.lineHeight);
  return { id: 'est', height, usedFallback: true, approxLines: lines };
}

export function createHeuristicMeasurer(): TextMeasurer {
  return async (requests) =>
    requests.map((req) => {
      const result = estimateTextHeight(req.text, req.width, req.style);
      return { ...result, id: req.id };
    });
}

const measureCache = new Map<string, number>();

export function measureCacheKey(req: TextMeasureRequest): string {
  const hash = simpleHash(req.text);
  const s = req.style;
  return [req.width, s.family, s.style, s.size, s.lineHeight, s.tracking, hash].join('|');
}

export function getCachedHeight(key: string): number | undefined {
  return measureCache.get(key);
}

export function setCachedHeight(key: string, height: number): void {
  measureCache.set(key, height);
}

export function clearMeasureCache(): void {
  measureCache.clear();
}

function simpleHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Находит максимальный полуоткрытый UTF-16 диапазон, вмещающийся в maxHeight. */
export async function fitTextRange(
  text: string,
  width: number,
  style: TypeStyle,
  maxHeight: number,
  measure: TextMeasurer,
): Promise<[number, number]> {
  if (!text) return [0, 0];
  const full = await measure([{ id: 'full', text, width, style }]);
  if (full[0].height <= maxHeight) return [0, text.length];

  let lo = 0;
  let hi = text.length;
  let best = 0;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const cut = snapToWordBoundary(text, mid);
    const slice = text.slice(0, cut);
    const res = await measure([{ id: `m${cut}`, text: slice, width, style }]);
    if (res[0].height <= maxHeight) {
      best = cut;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return [0, best];
}

export function snapToWordBoundary(text: string, index: number): number {
  if (index <= 0) return 0;
  if (index >= text.length) return text.length;
  if (/\s/.test(text[index - 1]!) || /\s/.test(text[index]!)) return index;
  let i = index;
  while (i > 0 && !/\s/.test(text[i - 1]!)) i -= 1;
  return i;
}
