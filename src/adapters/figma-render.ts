/// <reference types="@figma/plugin-typings" />
import type { BookProject, LayoutVersion, PageLayout, ValidationReport } from '../core/schema';
import { contentBoxForPage } from '../core/grid';
import { ROLE_LAYER_PREFIX_RU } from '../core/roles';
import { ptToFigmaUnits } from '../core/units';
import { validatePageLayout } from '../core/validation';
import { base64ToBytes, bytesToBase64 } from './base64';
import { loadFontWithFallback } from './figma-measure';
import { writeNodeMeta } from './plugin-data';

export interface RenderResult {
  version: LayoutVersion;
  nodeIds: string[];
  report: ValidationReport;
}

export async function renderVersionToFigma(
  project: BookProject,
  version: LayoutVersion,
  mode: 'preview-temp' | 'export',
  options: { showGrid?: boolean } = {},
): Promise<RenderResult> {
  const nodeIds: string[] = [];
  const issues: ValidationReport['issues'] = [];

  // Группы разворотов на холсте (только export)
  const spreadGroups = new Map<string, FrameNode>();
  if (mode === 'export' && version.spreads.length) {
    for (const spread of version.spreads) {
      const group = figma.createFrame();
      group.name = spread.label ?? `Разворот · ${spread.kind}`;
      group.fills = [];
      group.clipsContent = false;
      group.layoutMode = 'HORIZONTAL';
      group.primaryAxisSizingMode = 'AUTO';
      group.counterAxisSizingMode = 'AUTO';
      group.itemSpacing = 0;
      writeNodeMeta(group, 'spreadId', spread.id);
      writeNodeMeta(group, 'spreadKind', spread.kind);
      if (spread.chapterId) writeNodeMeta(group, 'chapterId', spread.chapterId);
      writeNodeMeta(group, 'versionId', version.id);
      figma.currentPage.appendChild(group);
      spreadGroups.set(spread.id, group);
      nodeIds.push(group.id);
    }
  }

  const pageToSpread = new Map<string, string>();
  for (const spread of version.spreads) {
    if (spread.leftPageId) pageToSpread.set(spread.leftPageId, spread.id);
    if (spread.rightPageId) pageToSpread.set(spread.rightPageId, spread.id);
    if (spread.singlePageId) pageToSpread.set(spread.singlePageId, spread.id);
  }

  let cursorX = 0;
  for (const page of version.pages) {
    const box =
      page.pageType === 'poster'
        ? { x: 0, y: 0, w: project.design.page.width, h: project.design.page.height }
        : contentBoxForPage(project.design, page.side);
    const report = validatePageLayout(page, box, {
      allowOverlap: page.pageType === 'poster',
    });
    issues.push(...report.issues);
    const frame = await createPageFrame(project, page, version, mode, options);
    const spreadId = pageToSpread.get(page.id);
    const group = spreadId ? spreadGroups.get(spreadId) : undefined;
    if (group && mode === 'export') {
      group.appendChild(frame);
    } else {
      frame.x = cursorX;
      frame.y = 0;
      cursorX += frame.width + 40;
    }
    nodeIds.push(frame.id);
  }

  // Разнести группы разворотов по горизонтали
  if (mode === 'export') {
    let gx = 0;
    for (const group of spreadGroups.values()) {
      group.x = gx;
      group.y = 0;
      gx += group.width + 80;
    }
  }

  return {
    version,
    nodeIds,
    report: { ok: !issues.some((i) => i.severity === 'error'), issues },
  };
}

async function createPageFrame(
  project: BookProject,
  page: PageLayout,
  version: LayoutVersion,
  mode: 'preview-temp' | 'export',
  options: { showGrid?: boolean } = {},
): Promise<FrameNode> {
  const frame = figma.createFrame();
  const index = String(page.folioNumber ?? page.pageIndex + 1).padStart(3, '0');
  const sideLabel =
    page.side === 'left' ? 'левая' : page.side === 'right' ? 'правая' : 'полоса';
  frame.name =
    mode === 'export'
      ? page.exportName ??
        `${index} — ${page.chapterTitle ?? version.label ?? 'книга'} · ${page.pageType} · ${sideLabel}`
      : `__swissss_preview_${page.id}`;
  frame.resize(ptToFigmaUnits(project.design.page.width), ptToFigmaUnits(project.design.page.height));
  frame.fills = [{ type: 'SOLID', color: hexToRgb(project.design.colors.paper) }];
  frame.clipsContent = true;
  frame.x = 0;
  frame.y = 0;
  writeNodeMeta(frame, 'pageId', page.id);
  writeNodeMeta(frame, 'versionId', version.id);
  writeNodeMeta(frame, 'pageType', page.pageType);
  writeNodeMeta(frame, 'side', page.side);
  if (page.chapterId) writeNodeMeta(frame, 'chapterId', page.chapterId);
  if (page.chapterTitle) writeNodeMeta(frame, 'chapterTitle', page.chapterTitle);
  if (page.folioNumber != null) writeNodeMeta(frame, 'folio', String(page.folioNumber));

  if (options.showGrid && mode === 'export') {
    applyLayoutGrids(frame, project, page);
  }

  const sectionFrames = new Map<string, FrameNode>();

  const parentFor = (sectionId: string | undefined, sectionTitle: string | undefined): FrameNode => {
    if (!sectionId) return frame;
    let group = sectionFrames.get(sectionId);
    if (!group) {
      group = figma.createFrame();
      group.name = sectionTitle?.trim() || `Блок · ${sectionId}`;
      group.fills = [];
      group.clipsContent = false;
      group.resize(frame.width, frame.height);
      group.x = 0;
      group.y = 0;
      frame.appendChild(group);
      sectionFrames.set(sectionId, group);
    }
    return group;
  };

  for (const block of page.blocks) {
    const content = findContent(project, block.contentId);
    const sectionId = block.sectionId ?? content?.sectionId;
    const parent = parentFor(sectionId, content?.sectionTitle);
    const sectionPrefix = content?.sectionTitle ? `${content.sectionTitle} · ` : '';

    if (block.styleId === 'image' || content?.role === 'image') {
      const asset = project.assets.find((a) => a.id === content?.assetId || a.id === block.contentId);
      const rect = figma.createRectangle();
      rect.name = `${sectionPrefix}${ROLE_LAYER_PREFIX_RU.image} · ${asset?.name ?? block.contentId}`;
      rect.x = ptToFigmaUnits(block.rect.x);
      rect.y = ptToFigmaUnits(block.rect.y);
      rect.resize(ptToFigmaUnits(block.rect.w), ptToFigmaUnits(block.rect.h));
      if (asset?.dataUrl) {
        const image = figma.createImage(dataUrlToBytes(asset.dataUrl));
        rect.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: image.hash }];
      } else {
        rect.fills = [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.85 } }];
      }
      writeNodeMeta(rect, 'blockId', block.id);
      parent.appendChild(rect);
      continue;
    }

    const style = block.styleId ? project.design.typeStyles[block.styleId] : undefined;
    const loaded = await loadFontWithFallback(style?.family ?? 'PT Sans', style?.style ?? 'Regular');
    const textNode = figma.createText();
    textNode.fontName = loaded.fontName;
    const fullText =
      content?.text ??
      (block.styleId === 'folio' && page.folioNumber != null
        ? String(page.folioNumber)
        : block.styleId === 'runningHeader'
          ? page.chapterTitle ?? project.title
          : '');
    const slice = block.textRange ? fullText.slice(block.textRange[0], block.textRange[1]) : fullText;
    textNode.fontSize = style?.size ?? 10;
    textNode.lineHeight = { value: style?.lineHeight ?? 14, unit: 'PIXELS' };
    textNode.letterSpacing = { value: style?.tracking ?? 0, unit: 'PIXELS' };
    textNode.characters = slice || ' ';
    const role = content?.role ?? block.styleId ?? 'body';
    const isHeadingInk =
      role === 'heading' ||
      role === 'subheading' ||
      role === 'kicker' ||
      role === 'fact' ||
      role === 'quote';
    textNode.fills = [
      {
        type: 'SOLID',
        color: hexToRgb(
          isHeadingInk
            ? project.design.colors.heading ?? project.design.colors.text
            : project.design.colors.text,
        ),
      },
    ];
    textNode.textAlignHorizontal = mapAlign(style?.align ?? 'left');
    textNode.textAutoResize = 'HEIGHT';
    textNode.x = ptToFigmaUnits(block.rect.x);
    textNode.y = ptToFigmaUnits(block.rect.y);
    textNode.resize(
      ptToFigmaUnits(block.rect.w),
      ptToFigmaUnits(Math.max(style?.lineHeight ?? 14, block.rect.h)),
    );
    if (textNode.height > ptToFigmaUnits(block.rect.h) + 0.5) {
      textNode.textAutoResize = 'NONE';
      textNode.resize(ptToFigmaUnits(block.rect.w), ptToFigmaUnits(block.rect.h));
    }
    const prefix =
      role in ROLE_LAYER_PREFIX_RU
        ? ROLE_LAYER_PREFIX_RU[role as keyof typeof ROLE_LAYER_PREFIX_RU]
        : role;
    textNode.name = `${sectionPrefix}${prefix} · ${content?.text?.slice(0, 24) || block.contentId}`;
    writeNodeMeta(textNode, 'blockId', block.id);
    parent.appendChild(textNode);
  }

  // Родитель добавит frame в группу разворота или на страницу
  if (mode === 'preview-temp') {
    figma.currentPage.appendChild(frame);
  } else if (frame.parent == null) {
    figma.currentPage.appendChild(frame);
  }
  return frame;
}

export async function exportPagePreviewPng(
  project: BookProject,
  page: PageLayout,
  versionLabel = 'preview',
): Promise<string> {
  const tempVersion: LayoutVersion = {
    id: 'tmp',
    seed: 0,
    designSystemRevision: 'tmp',
    pages: [page],
    spreads: [],
    score: {
      referenceFit: 0,
      hierarchy: 0,
      imageIntegrity: 0,
      balance: 0,
      rhythm: 0,
      novelty: 0,
      total: 0,
    },
    createdAt: new Date().toISOString(),
    label: versionLabel,
  };

  let frame: FrameNode | null = null;
  try {
    frame = await createPageFrame(project, page, tempVersion, 'preview-temp');
    const bytes = await frame.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } });
    return bytesToBase64(bytes);
  } finally {
    frame?.remove();
  }
}

function findContent(project: BookProject, contentId: string) {
  for (const chapter of project.chapters) {
    const block = chapter.blocks.find((b) => b.id === contentId);
    if (block) return block;
  }
  return undefined;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  return base64ToBytes(base64);
}

function mapAlign(align: string): 'LEFT' | 'RIGHT' | 'CENTER' | 'JUSTIFIED' {
  switch (align) {
    case 'right':
      return 'RIGHT';
    case 'center':
      return 'CENTER';
    case 'justify':
      return 'JUSTIFIED';
    default:
      return 'LEFT';
  }
}

function hexToRgb(hex: string): RGB {
  const raw = hex.replace('#', '');
  const value = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = Number.parseInt(value, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

/** Нативные layoutGrids Figma: колонки, ряды, базовая линия. */
function applyLayoutGrids(
  frame: FrameNode,
  project: BookProject,
  page: PageLayout,
): void {
  const design = project.design;
  const spec =
    design.gridCandidates.find((g) => g.id === page.gridId) ?? design.gridCandidates[0];
  if (!spec) return;

  const box = contentBoxForPage(design, page.side);
  const colW =
    (box.w - spec.columnGap * Math.max(0, spec.columns - 1)) / Math.max(1, spec.columns);
  const rowH = (box.h - spec.rowGap * Math.max(0, spec.rows - 1)) / Math.max(1, spec.rows);
  const gridColor = { r: 0.75, g: 0.15, b: 0.15, a: 0.35 };
  const baselineColor = { r: 0.2, g: 0.35, b: 0.75, a: 0.25 };

  const grids: LayoutGrid[] = [
    {
      pattern: 'COLUMNS',
      alignment: 'MIN',
      sectionSize: ptToFigmaUnits(colW),
      count: spec.columns,
      gutterSize: ptToFigmaUnits(spec.columnGap),
      offset: ptToFigmaUnits(box.x),
      visible: true,
      color: gridColor,
    },
    {
      pattern: 'ROWS',
      alignment: 'MIN',
      sectionSize: ptToFigmaUnits(rowH),
      count: spec.rows,
      gutterSize: ptToFigmaUnits(spec.rowGap),
      offset: ptToFigmaUnits(box.y),
      visible: true,
      color: gridColor,
    },
  ];

  if (design.baseline.step > 0) {
    grids.push({
      pattern: 'GRID',
      sectionSize: ptToFigmaUnits(design.baseline.step),
      visible: true,
      color: baselineColor,
    });
  }

  frame.layoutGrids = grids;
}
