export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  precachedPromptTokens?: number;
};

export type SessionUsageSnapshot = {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  byOperation: Record<string, number>;
};

/** Накопитель расхода токенов за сессию UI (в памяти, не в git/storage). */
export class SessionUsageStore {
  private calls = 0;
  private promptTokens = 0;
  private completionTokens = 0;
  private totalTokens = 0;
  private byOperation: Record<string, number> = {};

  add(usage: TokenUsage | undefined, operation = 'chat'): void {
    if (!usage) return;
    this.calls += 1;
    this.promptTokens += usage.promptTokens || 0;
    this.completionTokens += usage.completionTokens || 0;
    this.totalTokens += usage.totalTokens || 0;
    this.byOperation[operation] = (this.byOperation[operation] || 0) + (usage.totalTokens || 0);
  }

  snapshot(): SessionUsageSnapshot {
    return {
      calls: this.calls,
      promptTokens: this.promptTokens,
      completionTokens: this.completionTokens,
      totalTokens: this.totalTokens,
      byOperation: { ...this.byOperation },
    };
  }

  reset(): void {
    this.calls = 0;
    this.promptTokens = 0;
    this.completionTokens = 0;
    this.totalTokens = 0;
    this.byOperation = {};
  }
}

export const sharedSessionUsage = new SessionUsageStore();

/** Простой LRU-кэш ответов одинаковых запросов (экономия повторных кликов). */
export class ResponseCache<T> {
  private readonly map = new Map<string, T>();
  constructor(private readonly maxEntries = 24) {}

  get(key: string): T | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    // refresh LRU order
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export function hashPayload(parts: unknown[]): string {
  // Быстрый некриптографический хэш для кэша сессии.
  const raw = JSON.stringify(parts);
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
