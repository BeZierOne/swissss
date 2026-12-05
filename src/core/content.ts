import type { Chapter, ContentBlock, ContentRole, ImportedMaterial } from './schema';
import { createId } from './schema';

export interface ParsedTextFile {
  title: string;
  paragraphs: string[];
}

/** Разбор простого TXT/Markdown без LLM: заголовки # и абзацы. */
export function parsePlainText(raw: string, fallbackTitle = 'Без названия'): ParsedTextFile {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');
  let title = fallbackTitle;
  const bodyLines: string[] = [];

  for (const line of lines) {
    const heading = /^#\s+(.+)$/.exec(line.trim());
    if (heading && title === fallbackTitle) {
      title = heading[1].trim();
      continue;
    }
    bodyLines.push(line);
  }

  const paragraphs = bodyLines
    .join('\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);

  return { title, paragraphs };
}

export function materialsToChapter(
  materials: ImportedMaterial[],
  chapterId = createId('ch'),
  chapterTitle = 'Глава 1',
): Chapter {
  const blocks: ContentBlock[] = [];
  let order = 0;

  for (const item of materials) {
    if (item.kind === 'text') {
      const role: ContentRole = item.roleHint ?? guessTextRole(item.text, order);
      blocks.push({
        id: item.id || createId('blk'),
        role,
        text: item.text,
        priority: role === 'heading' ? 100 : 50,
        chapterId,
        order: order++,
        sectionId: item.sectionId,
        sectionTitle: item.sectionTitle,
      });
      continue;
    }

    const imageId = item.id || createId('img');
    blocks.push({
      id: imageId,
      role: 'image',
      assetId: imageId,
      priority: 80,
      chapterId,
      order: order++,
      sectionId: item.sectionId,
      sectionTitle: item.sectionTitle,
    });

    if (item.caption?.trim()) {
      blocks.push({
        id: createId('cap'),
        role: 'caption',
        text: item.caption.trim(),
        linkedTo: imageId,
        priority: 40,
        chapterId,
        order: order++,
        sectionId: item.sectionId,
        sectionTitle: item.sectionTitle,
      });
    }
  }

  return { id: chapterId, title: chapterTitle, blocks };
}

export function guessTextRole(text: string, order: number): ContentRole {
  const trimmed = text.trim();
  if (order === 0 && trimmed.length < 120 && !trimmed.includes('\n')) {
    return 'heading';
  }
  if (trimmed.length < 180 && /^[«"].+[»"]$/.test(trimmed)) {
    return 'quote';
  }
  return 'body';
}

export function countChars(text: string): number {
  return [...text].length;
}

export function summarizeMaterials(materials: ImportedMaterial[]): {
  texts: number;
  images: number;
  captions: number;
  totalChars: number;
} {
  let texts = 0;
  let images = 0;
  let captions = 0;
  let totalChars = 0;

  for (const m of materials) {
    if (m.kind === 'text') {
      texts += 1;
      totalChars += countChars(m.text);
    } else {
      images += 1;
      if (m.caption) {
        captions += 1;
        totalChars += countChars(m.caption);
      }
    }
  }

  return { texts, images, captions, totalChars };
}
