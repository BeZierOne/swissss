import type { Asset, ImportedMaterial } from '../core/schema';
import { createId } from '../core/schema';
import sampleText from '../../fixtures/sample-chapter.txt?raw';
import captionsJson from '../../fixtures/captions.json';
import plate01 from '../../fixtures/images/plate-01.png';
import plate02 from '../../fixtures/images/plate-02.png';
import plate03 from '../../fixtures/images/plate-03.png';

const imageUrls: Record<string, string> = {
  'plate-01.png': plate01,
  'plate-02.png': plate02,
  'plate-03.png': plate03,
};

const imageSizes: Record<string, { width: number; height: number }> = {
  'plate-01.png': { width: 900, height: 1200 },
  'plate-02.png': { width: 1400, height: 900 },
  'plate-03.png': { width: 1100, height: 1100 },
};

export function createDemoMaterials(): {
  materials: ImportedMaterial[];
  assets: Asset[];
  title: string;
  charCount: number;
} {
  const headingMatch = /^#\s+(.+)$/m.exec(sampleText);
  const title = headingMatch?.[1]?.trim() ?? 'Синтетическая глава';
  const body = sampleText.replace(/^#\s+.+\n+/, '').trim();
  const materials: ImportedMaterial[] = [
    {
      kind: 'text',
      id: createId('txt'),
      name: 'Заголовок',
      text: title,
      roleHint: 'heading',
    },
    {
      kind: 'text',
      id: createId('txt'),
      name: 'Основной текст',
      text: body,
      roleHint: 'body',
    },
  ];
  const assets: Asset[] = [];

  for (const item of captionsJson as Array<{ image: string; caption: string }>) {
    const id = createId('img');
    const size = imageSizes[item.image] ?? { width: 1000, height: 1000 };
    const dataUrl = imageUrls[item.image] ?? '';
    assets.push({
      id,
      kind: 'image',
      name: item.image,
      width: size.width,
      height: size.height,
      sourceRef: `fixtures/images/${item.image}`,
      dataUrl,
    });
    materials.push({
      kind: 'image',
      id,
      name: item.image,
      width: size.width,
      height: size.height,
      sourceRef: `fixtures/images/${item.image}`,
      dataUrl,
      caption: item.caption,
    });
  }

  return {
    materials,
    assets,
    title,
    charCount: [...sampleText].length,
  };
}
