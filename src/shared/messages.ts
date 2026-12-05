import type {
  Asset,
  BookProject,
  ImportedMaterial,
  LayoutVersion,
  PageLayout,
  ValidationReport,
} from '../core/schema';
import type { LlmSettings } from '../core/llm/schemas';

export type FontFamilyInfo = {
  family: string;
  styles: string[];
};

export type PluginRequest =
  | { type: 'PING'; requestId: string }
  | { type: 'IMPORT_SELECTION'; requestId: string }
  | { type: 'LIST_AVAILABLE_FONTS'; requestId: string }
  | {
      type: 'MEASURE_TEXT_BATCH';
      requestId: string;
      items: Array<{
        id: string;
        text: string;
        width: number;
        family: string;
        style: string;
        size: number;
        lineHeight: number;
        tracking: number;
      }>;
    }
  | {
      type: 'RENDER_BOOK';
      requestId: string;
      project: BookProject;
      versionId: string;
      mode: 'preview-temp' | 'export';
      /** Навесить layoutGrids (колонки/ряды/baseline) на фреймы полос. */
      showGrid?: boolean;
    }
  | {
      type: 'EXPORT_PREVIEW';
      requestId: string;
      page: PageLayout;
      project: BookProject;
      scale?: number;
    }
  | { type: 'CANCEL_JOB'; requestId: string; jobId: string }
  | { type: 'SAVE_PROJECT'; requestId: string; project: BookProject }
  | { type: 'LOAD_PROJECT'; requestId: string }
  | { type: 'SAVE_LLM_SETTINGS'; requestId: string; settings: LlmSettings }
  | { type: 'LOAD_LLM_SETTINGS'; requestId: string };

export type PluginResponse =
  | { type: 'PONG'; requestId: string; pluginName: string }
  | {
      type: 'IMPORT_SELECTION_RESULT';
      requestId: string;
      materials: ImportedMaterial[];
      assets: Asset[];
    }
  | {
      type: 'LIST_AVAILABLE_FONTS_RESULT';
      requestId: string;
      families: FontFamilyInfo[];
    }
  | {
      type: 'MEASURE_TEXT_BATCH_RESULT';
      requestId: string;
      heights: Array<{ id: string; height: number; usedFallback: boolean }>;
    }
  | {
      type: 'RENDER_BOOK_RESULT';
      requestId: string;
      version: LayoutVersion;
      nodeIds: string[];
      report: ValidationReport;
    }
  | {
      type: 'EXPORT_PREVIEW_RESULT';
      requestId: string;
      pageId: string;
      pngBase64: string;
    }
  | { type: 'SAVE_PROJECT_RESULT'; requestId: string; ok: true }
  | { type: 'LOAD_PROJECT_RESULT'; requestId: string; project: BookProject | null }
  | { type: 'SAVE_LLM_SETTINGS_RESULT'; requestId: string; ok: true }
  | { type: 'LOAD_LLM_SETTINGS_RESULT'; requestId: string; settings: LlmSettings }
  | { type: 'ERROR'; requestId: string; message: string; code?: string }
  | { type: 'PROGRESS'; requestId: string; progress: number; message: string };

export type UiToMainMessage = PluginRequest;
export type MainToUiMessage = PluginResponse;

export function isPluginResponse(value: unknown): value is PluginResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string' &&
    'requestId' in value
  );
}
