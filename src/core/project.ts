import type { Asset, BookProject, DesignSystem, ImportedMaterial, LayoutVersion } from './schema';
import { SCHEMA_VERSION, createId } from './schema';
import { materialsToChapter, parsePlainText } from './content';
import { createSwissEditorialDesign } from '../presets/swiss-editorial';
import { generateEditorialVariants, type GeneratePageResult } from './candidates';
import type { TextMeasurer } from './typography';
import { createHeuristicMeasurer } from './typography';

export function buildProjectFromMaterials(
  title: string,
  materials: ImportedMaterial[],
  assets: Asset[],
  design?: DesignSystem,
): BookProject {
  const texts = materials.filter((m) => m.kind === 'text');
  const images = materials.filter((m) => m.kind === 'image');

  const normalized: ImportedMaterial[] = [];
  if (texts.length === 1 && texts[0].text.includes('\n')) {
    const parsed = parsePlainText(texts[0].text, title);
    normalized.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Заголовок',
      text: parsed.title,
      roleHint: 'heading',
    });
    normalized.push({
      kind: 'text',
      id: createId('txt'),
      name: 'Текст',
      text: parsed.paragraphs.join('\n\n'),
      roleHint: 'body',
    });
  } else {
    normalized.push(...texts);
  }
  normalized.push(...images);

  const chapter = materialsToChapter(normalized, createId('ch'), title);
  const assetMap = new Map<string, Asset>();
  for (const asset of assets) assetMap.set(asset.id, asset);
  for (const image of images) {
    if (!assetMap.has(image.id)) {
      assetMap.set(image.id, {
        id: image.id,
        kind: 'image',
        name: image.name,
        width: image.width,
        height: image.height,
        sourceRef: image.sourceRef,
        dataUrl: image.dataUrl,
      });
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId('book'),
    title,
    design: design ?? createSwissEditorialDesign(),
    chapters: [chapter],
    assets: [...assetMap.values()],
    versions: [],
    locks: [],
  };
}

export async function composeFirstPageVariants(
  project: BookProject,
  options?: {
    seed?: number;
    variantCount?: number;
    measurer?: TextMeasurer;
  },
): Promise<GeneratePageResult & { project: BookProject }> {
  const chapter = project.chapters[0];
  if (!chapter) {
    return { versions: [], warnings: ['Нет главы'], project };
  }
  const result = await generateEditorialVariants(project.design, chapter, project.assets, {
    seed: options?.seed ?? 42,
    variantCount: options?.variantCount ?? 4,
    measurer: options?.measurer ?? createHeuristicMeasurer(),
  });

  const next: BookProject = {
    ...project,
    versions: result.versions,
    activeVersionId: result.versions[0]?.id,
  };
  return { ...result, project: next };
}

export function getActiveVersion(project: BookProject): LayoutVersion | undefined {
  if (project.activeVersionId) {
    return project.versions.find((v) => v.id === project.activeVersionId);
  }
  return project.versions[0];
}
