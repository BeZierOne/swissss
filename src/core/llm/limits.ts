/** Обрезает текст с пометкой, если превышен лимит символов. */
export function truncateText(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean; originalLength: number } {
  const originalLength = text.length;
  if (originalLength <= maxChars) {
    return { text, truncated: false, originalLength };
  }
  const cut = Math.max(0, maxChars - 80);
  return {
    text: `${text.slice(0, cut)}\n\n[…текст обрезан: ${originalLength} → ${cut} символов…]`,
    truncated: true,
    originalLength,
  };
}

export function assertConsent(allowSend: boolean): void {
  if (!allowSend) {
    throw new Error(
      'Отправка в GigaChat выключена. Включите «Разрешить отправку в GigaChat» в настройках.',
    );
  }
}

export function assertCredentials(credentials: string, transport: string): void {
  if (transport === 'mock') return;
  if (!credentials.trim()) {
    throw new Error('Не задан ключ авторизации GigaChat. Введите его в настройках.');
  }
}
