import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'fixtures/images');
mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function pngRGB(width, height, colorAt) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x, y, width, height);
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

const plates = [
  {
    name: 'plate-01.png',
    width: 900,
    height: 1200,
    colorAt: (x, y, w, h) => {
      const t = y / h;
      return [Math.round(40 + 80 * t), Math.round(55 + 90 * (1 - t)), Math.round(70 + 60 * t)];
    },
  },
  {
    name: 'plate-02.png',
    width: 1400,
    height: 900,
    colorAt: (x, y, w, h) => {
      const band = Math.floor((y / h) * 8) % 2;
      return band ? [210, 205, 198] : [120, 125, 130];
    },
  },
  {
    name: 'plate-03.png',
    width: 1100,
    height: 1100,
    colorAt: (x, y, w, h) => {
      const d = (x + y) / (w + h);
      return [Math.round(180 - 90 * d), Math.round(160 - 40 * d), Math.round(140 + 50 * d)];
    },
  },
];

for (const plate of plates) {
  const buf = pngRGB(plate.width, plate.height, plate.colorAt);
  writeFileSync(resolve(outDir, plate.name), buf);
}

const text = readFileSync(resolve(root, 'fixtures/sample-chapter.txt'), 'utf8');
const chars = [...text].length;
writeFileSync(
  resolve(root, 'fixtures/meta.json'),
  JSON.stringify(
    {
      textFile: 'sample-chapter.txt',
      charCount: chars,
      images: plates.map((p) => ({ file: p.name, width: p.width, height: p.height })),
      captionsFile: 'captions.json',
    },
    null,
    2,
  ),
);

console.log(`fixtures ready: ${chars} chars, ${plates.length} images`);
