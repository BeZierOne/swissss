/// <reference types="@figma/plugin-typings" />
import {
  DEFAULT_LLM_SETTINGS,
  LlmSettingsSchema,
  type LlmSettings,
} from '../core/llm/schemas';

const LLM_SETTINGS_KEY = 'swissss.llm.settings.v1';

export async function saveLlmSettings(settings: LlmSettings): Promise<void> {
  const parsed = LlmSettingsSchema.parse(settings);
  await figma.clientStorage.setAsync(LLM_SETTINGS_KEY, parsed);
}

export async function loadLlmSettings(): Promise<LlmSettings> {
  const raw = await figma.clientStorage.getAsync(LLM_SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_LLM_SETTINGS };
  const parsed = LlmSettingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_LLM_SETTINGS };
}
