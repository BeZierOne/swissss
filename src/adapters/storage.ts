/// <reference types="@figma/plugin-typings" />
import type { BookProject } from '../core/schema';
import { BookProjectSchema } from '../core/schema';

const PROJECT_KEY = 'swissss.project.v1';

export async function saveProject(project: BookProject): Promise<void> {
  const parsed = BookProjectSchema.parse(project);
  await figma.clientStorage.setAsync(PROJECT_KEY, parsed);
}

export async function loadProject(): Promise<BookProject | null> {
  const raw = await figma.clientStorage.getAsync(PROJECT_KEY);
  if (!raw) return null;
  const parsed = BookProjectSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
