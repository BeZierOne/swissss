import { describe, expect, it } from 'vitest';
import {
  createHeuristicMeasurer,
  estimateTextHeight,
  fitTextRange,
  snapToWordBoundary,
} from '../core/typography';

const body = {
  family: 'Inter',
  style: 'Regular',
  size: 10,
  lineHeight: 14,
  tracking: 0,
  align: 'left' as const,
};

describe('typography', () => {
  it('оценивает высоту текста эвристикой', () => {
    const result = estimateTextHeight('Короткий текст для проверки высоты строки.', 200, body);
    expect(result.height).toBeGreaterThanOrEqual(body.lineHeight);
    expect(result.usedFallback).toBe(true);
  });

  it('обрезает по границе слова', () => {
    expect(snapToWordBoundary('один два три', 6)).toBe(5);
  });

  it('подбирает вместимый диапазон текста', async () => {
    const text = 'слово '.repeat(200);
    const measurer = createHeuristicMeasurer();
    const [, end] = await fitTextRange(text, 160, body, body.lineHeight * 5, measurer);
    expect(end).toBeGreaterThan(0);
    expect(end).toBeLessThan(text.length);
  });
});
