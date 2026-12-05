import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Asset, ImportedMaterial } from './schema';
import { createId } from './schema';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export interface SyntheticFixture {
  title: string;
  text: string;
  charCount: number;
  materials: ImportedMaterial[];
  assets: Asset[];
}

export function loadSyntheticFixture(): SyntheticFixture {
  const text = readFileSync(resolve(root, 'fixtures/sample-chapter.txt'), 'utf8');
  const captions = JSON.parse(
    readFileSync(resolve(root, 'fixtures/captions.json'), 'utf8'),
  ) as Array<{ image: string; caption: string }>;

  const materials: ImportedMaterial[] = [];
  const assets: Asset[] = [];

  const headingMatch = /^#\s+(.+)$/m.exec(text);
  const title = headingMatch?.[1]?.trim() ?? 'Синтетическая глава';
  materials.push({
    kind: 'text',
    id: createId('txt'),
    name: 'Заголовок',
    text: title,
    roleHint: 'heading',
  });
  const body = text.replace(/^#\s+.+\n+/, '').trim();
  materials.push({
    kind: 'text',
    id: createId('txt'),
    name: 'Основной текст',
    text: body,
    roleHint: 'body',
  });

  for (const item of captions) {
    const filePath = resolve(root, 'fixtures/images', item.image);
    const bytes = readFileSync(filePath);
    const size = readPngSize(bytes);
    const id = createId('img');
    const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`;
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
    title,
    text,
    charCount: [...text].length,
    materials,
    assets,
  };
}

function readPngSize(bytes: Buffer): { width: number; height: number } {
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}
