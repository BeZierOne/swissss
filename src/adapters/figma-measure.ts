/// <reference types="@figma/plugin-typings" />
import type { TextMeasureRequest, TextMeasureResult, TextMeasurer } from '../core/typography';
import { getCachedHeight, measureCacheKey, setCachedHeight } from '../core/typography';

/** PT Sans приоритетен (ТЗ); далее распространённые fallback. */
const FONT_FALLBACKS: Array<[string, string]> = [
  ['PT Sans', 'Regular'],
  ['PT Sans', 'Bold'],
  ['Inter', 'Regular'],
  ['Inter', 'Bold'],
  ['Roboto', 'Regular'],
  ['Roboto', 'Bold'],
];

export function createFigmaTextMeasurer(): TextMeasurer {
  return async (requests: TextMeasureRequest[]): Promise<TextMeasureResult[]> => {
    const results: TextMeasureResult[] = [];
    for (const req of requests) {
      const key = measureCacheKey(req);
      const cached = getCachedHeight(key);
      if (cached !== undefined) {
        results.push({ id: req.id, height: cached, usedFallback: false });
        continue;
      }

      const loaded = await loadFontWithFallback(req.style.family, req.style.style);
      const node = figma.createText();
      try {
        node.fontName = loaded.fontName;
        node.fontSize = req.style.size;
        node.lineHeight = { value: req.style.lineHeight, unit: 'PIXELS' };
        node.letterSpacing = { value: req.style.tracking, unit: 'PIXELS' };
        node.characters = req.text || ' ';
        node.textAutoResize = 'HEIGHT';
        node.resize(Math.max(1, req.width), Math.max(1, req.style.lineHeight));
        const height = node.height;
        setCachedHeight(key, height);
        results.push({ id: req.id, height, usedFallback: loaded.usedFallback });
      } finally {
        node.remove();
      }
    }
    return results;
  };
}

async function loadFontWithFallback(
  family: string,
  style: string,
): Promise<{ fontName: FontName; usedFallback: boolean }> {
  const styleCandidates = styleIncludesBold(style)
    ? [style, 'Bold', 'Regular']
    : [style, 'Regular', 'Bold'];

  const families = [family, ...FONT_FALLBACKS.map(([f]) => f)];
  const uniqueFamilies = [...new Set(families)];

  let usedFallback = false;
  for (const f of uniqueFamilies) {
    for (const s of styleCandidates) {
      try {
        const fontName = { family: f, style: s };
        await figma.loadFontAsync(fontName);
        if (f !== family || s !== style) usedFallback = true;
        return { fontName, usedFallback };
      } catch {
        usedFallback = true;
      }
    }
  }

  const lastResort = { family: 'Inter', style: 'Regular' };
  await figma.loadFontAsync(lastResort);
  return { fontName: lastResort, usedFallback: true };
}

function styleIncludesBold(style: string): boolean {
  return /bold|black|heavy/i.test(style);
}

export { loadFontWithFallback };
