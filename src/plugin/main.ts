/// <reference types="@figma/plugin-typings" />
import { importSelectionFromFigma } from '../adapters/figma-reference';
import { loadProject, saveProject } from '../adapters/storage';
import type { PluginRequest, PluginResponse } from '../shared/messages';

figma.showUI(__html__, { width: 360, height: 640, themeColors: true });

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
      case 'MEASURE_TEXT_BATCH':
        respond({
          type: 'ERROR',
          requestId: raw.requestId,
          code: 'NOT_IMPLEMENTED',
          message: 'Измерение текста будет в этапе 2',
        });
        break;
      case 'RENDER_BOOK':
      case 'EXPORT_PREVIEW':
        respond({
          type: 'ERROR',
          requestId: raw.requestId,
          code: 'NOT_IMPLEMENTED',
          message: 'Рендер и превью будут в этапе 2',
        });
        break;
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
