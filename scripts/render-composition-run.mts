/**
 * Рендер PNG до/после для docs/screenshots.
 * Запуск: npx tsx scripts/render-composition-run.mts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { loadSyntheticFixture } from '../src/core/fixtures';
import {
  applyContentAwareGrids,
  buildProjectFromMaterials,
  composeFirstPageVariants,
  gridLabelRu,
} from '../src/core/project';
import { createHeuristicMeasurer } from '../src/core/typography';
import {
  applyStripDesignSettings,
  DEFAULT_STRIP_DESIGN_SETTINGS,
  withFormat,
  type PageFormatId,
} from '../src/core/design-settings';
import { buildGridGeometry, type GridGeometry } from '../src/core/grid';
import { createId } from '../src/core/schema';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'docs/screenshots');
mkdirSync(outDir, { recursive: true });

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function pngRGB(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => [number, number, number],
): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x, y);
      const i = row + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const COLORS: Record<string, [number, number, number]> = {
  heading: [30, 30, 30],
  body: [70, 95, 120],
  image: [140, 120, 100],
  caption: [160, 150, 140],
  fact: [90, 70, 50],
  quote: [100, 80, 110],
  folio: [180, 180, 180],
  runningHeader: [180, 180, 180],
  paper: [247, 245, 242],
  grid: [200, 170, 160],
};

type BlockLike = { styleId?: string; rect: { x: number; y: number; w: number; h: number } };

function renderPage(
  pageW: number,
  pageH: number,
  blocks: BlockLike[],
  geometry: GridGeometry | null,
  scale = 1.15,
): Buffer {
  const W = Math.round(pageW * scale);
  const H = Math.round(pageH * scale);
  const paper = COLORS.paper;
  return pngRGB(W, H, (x, y) => {
    const px = x / scale;
    const py = y / scale;
    if (geometry) {
      for (const row of geometry.cells) {
        for (const cell of row) {
          const onEdge =
            (Math.abs(px - cell.x) < 0.7 || Math.abs(px - (cell.x + cell.w)) < 0.7) &&
            py >= cell.y &&
            py <= cell.y + cell.h;
          const onEdgeY =
            (Math.abs(py - cell.y) < 0.7 || Math.abs(py - (cell.y + cell.h)) < 0.7) &&
            px >= cell.x &&
            px <= cell.x + cell.w;
          if (onEdge || onEdgeY) return COLORS.grid;
        }
      }
    }
    for (const b of blocks) {
      const r = b.rect;
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        const c = COLORS[b.styleId ?? 'body'] ?? [120, 120, 120];
        if (
          px - r.x < 1.2 ||
          r.x + r.w - px < 1.2 ||
          py - r.y < 1.2 ||
          r.y + r.h - py < 1.2
        ) {
          return [Math.max(0, c[0] - 40), Math.max(0, c[1] - 40), Math.max(0, c[2] - 40)];
        }
        return c;
      }
    }
    return paper;
  });
}

/** Имитация старого float-размещения (проценты ширины, «магические» отступы). */
function legacyFloatLayout(
  pageW: number,
  pageH: number,
  margins: { top: number; bottom: number; inner: number; outer: number },
): BlockLike[] {
  const box = {
    x: margins.outer,
    y: margins.top,
    w: pageW - margins.outer - margins.inner,
    h: pageH - margins.top - margins.bottom,
  };
  let y = box.y;
  const heading = { styleId: 'heading', rect: { x: box.x, y, w: box.w, h: 36 } };
  y += 40;
  const imgW = box.w * 0.48;
  const imgH = Math.min(box.h * 0.35, 220);
  const image = {
    styleId: 'image',
    rect: { x: box.x + box.w - imgW, y, w: imgW, h: imgH },
  };
  const caption = {
    styleId: 'caption',
    rect: {
      x: image.rect.x,
      y: image.rect.y + image.rect.h - 28,
      w: image.rect.w,
      h: 24,
    },
  };
  const body = {
    styleId: 'body',
    rect: { x: box.x, y, w: image.rect.x - box.x - 8, h: imgH + 40 },
  };
  const fact = {
    styleId: 'fact',
    rect: {
      x: box.x,
      y: body.rect.y + body.rect.h + 12,
      w: box.w * 0.85,
      h: 48,
    },
  };
  return [heading, image, caption, body, fact];
}

async function shot(name: string, format: PageFormatId, label: string): Promise<void> {
  const settings = withFormat({ ...DEFAULT_STRIP_DESIGN_SETTINGS, facingPages: false }, format);
  const design = applyStripDesignSettings(settings);
  const fixture = loadSyntheticFixture();
  const materials = [
    ...fixture.materials,
    {
      kind: 'text' as const,
      id: createId('txt'),
      name: 'Факт',
      text: 'Высота купола — учебная величина для проверки врезки.',
      roleHint: 'fact' as const,
    },
  ];
  let project = buildProjectFromMaterials(fixture.title, materials, fixture.assets, design);
  project = applyContentAwareGrids(project, { format });

  const beforeBlocks = legacyFloatLayout(
    design.page.width,
    design.page.height,
    design.margins,
  );
  writeFileSync(
    resolve(outDir, `${name}-before.png`),
    renderPage(design.page.width, design.page.height, beforeBlocks, null),
  );

  const result = await composeFirstPageVariants(project, {
    seed: 42,
    variantCount: 3,
    measurer: createHeuristicMeasurer(),
    format,
  });
  const page = result.versions[0]?.pages[0];
  if (!page) throw new Error(`Нет варианта для ${name}`);
  const spec =
    result.project.design.gridCandidates.find((g) => g.id === page.gridId) ??
    result.project.design.gridCandidates[0]!;
  const geo = buildGridGeometry(result.project.design, spec, page.side);
  writeFileSync(
    resolve(outDir, `${name}-after.png`),
    renderPage(result.project.design.page.width, result.project.design.page.height, page.blocks, geo),
  );

  const meta = {
    label,
    format,
    gridId: page.gridId,
    gridLabel: gridLabelRu(page.gridId),
    score: result.versions[0]!.score.total,
    blockStyles: page.blocks.map((b) => b.styleId),
    warnings: page.warnings,
  };
  writeFileSync(resolve(outDir, `${name}-after.json`), JSON.stringify(meta, null, 2));
  console.log(`${name}: ${meta.gridLabel} · score ${meta.score.toFixed(3)}`);
}

await shot('a4-editorial', 'a4-portrait', 'A4 редакционная');
await shot('a4-gallery', 'a4-portrait', 'A4 с тремя фото');
await shot('square-editorial', 'square', 'Квадрат');
console.log('OK →', outDir);
