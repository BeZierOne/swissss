/// <reference types="@figma/plugin-typings" />
import { listAvailableFontFamilies } from '../adapters/figma-fonts';
import { importSelectionFromFigma } from '../adapters/figma-reference';
import { createFigmaTextMeasurer } from '../adapters/figma-measure';
import { exportPagePreviewPng, renderVersionToFigma } from '../adapters/figma-render';
import { loadLlmSettings, saveLlmSettings } from '../adapters/llm-settings';
import { loadProject, saveProject } from '../adapters/storage';
import type { PluginRequest, PluginResponse } from '../shared/messages';

figma.showUI(__html__, { width: 440, height: 780, themeColors: true });

figma.ui.onmessage = async (raw: PluginRequest) => {
  try {
    switch (raw.type) {
      case 'PING':
        respond({ type: 'PONG', requestId: raw.requestId, pluginName: 'Швейцар' });
        break;
      case 'IMPORT_SELECTION': {
        const result = await importSelectionFromFigma();
        respond({
          type: 'IMPORT_SELECTION_RESULT',
          requestId: raw.requestId,
          materials: result.materials,
          assets: result.assets,
        });
        break;
      }
      case 'LIST_AVAILABLE_FONTS': {
        const families = await listAvailableFontFamilies();
        respond({
          type: 'LIST_AVAILABLE_FONTS_RESULT',
          requestId: raw.requestId,
          families,
        });
        break;
      }
      case 'MEASURE_TEXT_BATCH': {
        const measurer = createFigmaTextMeasurer();
        const heights = await measurer(
          raw.items.map((item) => ({
            id: item.id,
            text: item.text,
            width: item.width,
            style: {
              family: item.family,
              style: item.style,
              size: item.size,
              lineHeight: item.lineHeight,
              tracking: item.tracking,
              align: 'left' as const,
            },
          })),
        );
        respond({
          type: 'MEASURE_TEXT_BATCH_RESULT',
          requestId: raw.requestId,
          heights,
        });
        break;
      }
      case 'RENDER_BOOK': {
        const version = raw.project.versions.find((v) => v.id === raw.versionId);
        if (!version) {
          respond({
            type: 'ERROR',
            requestId: raw.requestId,
            code: 'VERSION_NOT_FOUND',
            message: 'Версия не найдена',
          });
          break;
        }
        const result = await renderVersionToFigma(raw.project, version, raw.mode, {
          showGrid: raw.showGrid === true,
        });
        respond({
          type: 'RENDER_BOOK_RESULT',
          requestId: raw.requestId,
          version: result.version,
          nodeIds: result.nodeIds,
          report: result.report,
        });
        break;
      }
      case 'EXPORT_PREVIEW': {
        const pngBase64 = await exportPagePreviewPng(raw.project, raw.page);
        respond({
          type: 'EXPORT_PREVIEW_RESULT',
          requestId: raw.requestId,
          pageId: raw.page.id,
          pngBase64,
        });
        break;
      }
      case 'CANCEL_JOB':
        respond({
          type: 'ERROR',
          requestId: raw.requestId,
          code: 'NO_JOB',
          message: 'Активных задач нет',
        });
        break;
      case 'SAVE_PROJECT':
        await saveProject(raw.project);
        respond({ type: 'SAVE_PROJECT_RESULT', requestId: raw.requestId, ok: true });
        break;
      case 'LOAD_PROJECT': {
        const project = await loadProject();
        respond({ type: 'LOAD_PROJECT_RESULT', requestId: raw.requestId, project });
        break;
      }
      case 'SAVE_LLM_SETTINGS':
        await saveLlmSettings(raw.settings);
        respond({ type: 'SAVE_LLM_SETTINGS_RESULT', requestId: raw.requestId, ok: true });
        break;
      case 'LOAD_LLM_SETTINGS': {
        const settings = await loadLlmSettings();
        respond({ type: 'LOAD_LLM_SETTINGS_RESULT', requestId: raw.requestId, settings });
        break;
      }
      default:
        respond({
          type: 'ERROR',
          requestId: (raw as { requestId: string }).requestId,
          message: 'Неизвестное сообщение',
        });
    }
  } catch (error) {
    respond({
      type: 'ERROR',
      requestId: raw.requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

function respond(message: PluginResponse): void {
  figma.ui.postMessage(message);
}
