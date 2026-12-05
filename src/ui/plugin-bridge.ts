import type { MainToUiMessage, UiToMainMessage } from '@shared/messages';
import { isPluginResponse } from '@shared/messages';

type Pending = {
  resolve: (value: MainToUiMessage) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const pending = new Map<string, Pending>();
const listeners = new Set<(message: MainToUiMessage) => void>();

export function createRequestId(prefix = 'req'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function postToPlugin(message: UiToMainMessage): void {
  parent.postMessage({ pluginMessage: message }, '*');
}

export function requestFromPlugin<T extends MainToUiMessage>(
  message: UiToMainMessage,
  timeoutMs = 30_000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(message.requestId);
      reject(new Error(`Таймаут запроса ${message.type}`));
    }, timeoutMs);

    pending.set(message.requestId, {
      resolve: (value) => resolve(value as T),
      reject,
      timer,
    });

    postToPlugin(message);
  });
}

export function subscribePluginMessages(listener: (message: MainToUiMessage) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function startPluginBridge(): () => void {
  const onMessage = (event: MessageEvent) => {
    const raw = event.data?.pluginMessage ?? event.data;
    if (!isPluginResponse(raw)) return;

    const waiter = pending.get(raw.requestId);
    if (waiter && raw.type !== 'PROGRESS') {
      clearTimeout(waiter.timer);
      pending.delete(raw.requestId);
      if (raw.type === 'ERROR') {
        waiter.reject(new Error(raw.message));
      } else {
        waiter.resolve(raw);
      }
    }

    for (const listener of listeners) listener(raw);
  };

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
