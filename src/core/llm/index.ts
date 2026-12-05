import { GigaChatProvider } from './gigachat-provider';
import { MockLlmProvider } from './mock-provider';
import type { CreateProviderOptions, LlmProvider } from './provider';
import { DEFAULT_LLM_SETTINGS, type LlmSettings } from './schemas';

export * from './schemas';
export * from './json';
export * from './limits';
export * from './prompts';
export * from './provider';
export * from './mock-provider';
export * from './gigachat-provider';
export * from './apply-markup';
export * from './usage';

export function createLlmProvider(options: CreateProviderOptions): LlmProvider {
  const settings: LlmSettings = { ...DEFAULT_LLM_SETTINGS, ...options.settings };
  if (settings.provider === 'mock' || settings.transport === 'mock') {
    return new MockLlmProvider();
  }
  return new GigaChatProvider({ ...options, settings });
}
