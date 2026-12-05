/// <reference types="@figma/plugin-typings" />
import type { FontFamilyInfo } from '../shared/messages';

/** Локально доступные шрифты Figma Desktop через listAvailableFontsAsync. */
export async function listAvailableFontFamilies(): Promise<FontFamilyInfo[]> {
  const fonts = await figma.listAvailableFontsAsync();
  const map = new Map<string, Set<string>>();

  for (const entry of fonts) {
    const family = entry.fontName.family;
    const style = entry.fontName.style;
    let styles = map.get(family);
    if (!styles) {
      styles = new Set();
      map.set(family, styles);
    }
    styles.add(style);
  }

  const families: FontFamilyInfo[] = [...map.entries()]
    .map(([family, styles]) => ({
      family,
      styles: [...styles].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.family.localeCompare(b.family));

  return families;
}
