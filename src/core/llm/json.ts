/**
 * Извлекает и парсит JSON из ответа модели (сырой объект, ```json``` fence или встроенный {}).
 */
export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Пустой ответ модели');

  try {
    return JSON.parse(trimmed);
  } catch {
    /* continue */
  }

  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      /* continue */
    }
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      /* continue */
    }
  }

  throw new Error('Не удалось разобрать JSON из ответа модели');
}

export function parseJsonWithSchema<T>(
  raw: string,
  schema: { parse: (value: unknown) => T },
): T {
  const value = extractJsonObject(raw);
  return schema.parse(value);
}
