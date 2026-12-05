/// <reference types="@figma/plugin-typings" />
import type { Asset, ImportedMaterial } from '../core/schema';
import { createId } from '../core/schema';
import { figmaUnitsToPt } from '../core/units';
import { bytesToBase64 } from './base64';

export interface SelectionImportResult {
  materials: ImportedMaterial[];
  assets: Asset[];
}

/** Читает текущее выделение документа Figma в материалы плагина. */
export async function importSelectionFromFigma(): Promise<SelectionImportResult> {
  const materials: ImportedMaterial[] = [];
  const assets: Asset[] = [];
  const selection = figma.currentPage.selection;

  if (selection.length === 0) {
    throw new Error('Ничего не выделено. Выберите текстовые или графические слои.');
  }

  for (const node of selection) {
    await collectNode(node, materials, assets);
  }

  return { materials, assets };
}

async function collectNode(
  node: SceneNode,
  materials: ImportedMaterial[],
  assets: Asset[],
): Promise<void> {
  if (node.type === 'TEXT') {
    materials.push({
      kind: 'text',
      id: createId('txt'),
      name: node.name,
      text: node.characters,
    });
    return;
  }

  if ('fills' in node && Array.isArray(node.fills)) {
    for (const fill of node.fills) {
      if (fill.type !== 'IMAGE' || fill.visible === false || !fill.imageHash) continue;
      const image = figma.getImageByHash(fill.imageHash);
      if (!image) continue;
      const size = await image.getSizeAsync();
      const bytes = await image.getBytesAsync();
      const id = createId('img');
      const dataUrl = `data:image/png;base64,${bytesToBase64(bytes)}`;
      const width = figmaUnitsToPt(size.width);
      const height = figmaUnitsToPt(size.height);
      assets.push({
        id,
        kind: 'image',
        name: node.name,
        width,
        height,
        sourceRef: `figma:${fill.imageHash}`,
        dataUrl,
      });
      materials.push({
        kind: 'image',
        id,
        name: node.name,
        width,
        height,
        sourceRef: `figma:${fill.imageHash}`,
        dataUrl,
      });
    }
  }

  if ('children' in node) {
    for (const child of node.children) {
      await collectNode(child, materials, assets);
    }
  }
}
