import { describe, expect, it } from 'vitest';
import {
  breakRulesFromComposition,
  estimateLineCount,
  fitTextRangeWithBreakRules,
} from '../core/pagination';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { createHeuristicMeasurer } from '../core/typography';

describe('pagination / висячие строки', () => {
  const measurer = createHeuristicMeasurer();
  const style = createSwissEditorialDesign().typeStyles.body;
  const rules = breakRulesFromComposition(createSwissEditorialDesign().rules);

  it('откладывает блок, если высоты меньше minBlockLinesBeforeBreak', async () => {
    const text = 'Слово '.repeat(80);
    const result = await fitTextRangeWithBreakRules(
      text,
      200,
      style,
      style.lineHeight * 1.5,
      measurer,
      rules,
    );
    expect(result.deferred).toBe(true);
    expect(result.range[1]).toBe(0);
  });

  it('вмещает короткий текст целиком', async () => {
    const text = 'Короткий абзац для проверки.';
    const result = await fitTextRangeWithBreakRules(
      text,
      300,
      style,
      400,
      measurer,
      rules,
    );
    expect(result.deferred).toBe(false);
    expect(result.range).toEqual([0, text.length]);
  });

  it('estimateLineCount округляет по интерлиньяжу', () => {
    expect(estimateLineCount(28, 14)).toBe(2);
    expect(estimateLineCount(10, 14)).toBe(1);
  });
});
