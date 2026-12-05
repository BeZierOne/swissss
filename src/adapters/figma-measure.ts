/// <reference types="@figma/plugin-typings" />
import type { TextMeasureRequest, TextMeasureResult, TextMeasurer } from '../core/typography';
import { getCachedHeight, measureCacheKey, setCachedHeight } from '../core/typography';

const FONT_FALLBACKS: Array<[string, string]> = [
  ['Inter', 'Regular'],
  ['Inter', 'Bold'],
  ['Roboto', 'Regular'],
  ['Roboto', 'Bold'],
  ['PT Sans', 'Regular'],
  ['PT Sans', 'Bold'],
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

      const node = figma.createText();
      try {
        const loaded = await loadFontWithFallback(req.style.family, req.style.style);
        node.fontName = loaded.fontName;
        node.characters = req.text || ' ';
        node.fontSize = req.style.size;
        node.lineHeight = { value: req.style.lineHeight, unit: 'PIXELS' };
        node.letterSpacing = { value: req.style.tracking, unit: 'PIXELS' };
        node.textAutoResize = 'HEIGHT';
        node.resize(Math.max(1, req.width), req.style.lineHeight);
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
  const candidates: Array<[string, string]> = [[family, style], ...FONT_FALLBACKS];
  let usedFallback = false;
  for (const [f, s] of candidates) {
    try {
      const fontName = { family: f, style: s };
      await figma.loadFontAsync(fontName);
      if (f !== family || s !== style) usedFallback = true;
      return { fontName, usedFallback };
    } catch {
      usedFallback = true;
    }
  }
  const lastResort = { family: 'Inter', style: 'Regular' };
  await figma.loadFontAsync(lastResort);
  return { fontName: lastResort, usedFallback: true };
}
