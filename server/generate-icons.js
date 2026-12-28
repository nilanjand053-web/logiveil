import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');
fs.mkdirSync(publicDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function generatePng(size, outPath) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = size * 0.14;
  const rInner = size * 0.18;

  const isRoundedRect = (x, y, x0, y0, w, h, r) => {
    const dx = Math.max(x0 + r - x, 0, x - (x0 + w - r));
    const dy = Math.max(y0 + r - y, 0, y - (y0 + h - r));
    return dx * dx + dy * dy <= r * r;
  };

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const inOuter = isRoundedRect(x, y, 0, 0, size, size, size * 0.22);
      if (!inOuter) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const inInner = isRoundedRect(x, y, pad, pad, size - pad * 2, size - pad * 2, rInner);
      if (!inInner) {
        // Obsidian black frame
        raw[idx] = 11;
        raw[idx + 1] = 9;
        raw[idx + 2] = 23;
        raw[idx + 3] = 255;
        continue;
      }

      // Stylized "L" + accent dot
      const nx = x / size;
      const ny = y / size;
      const inLVert = nx >= 0.34 && nx <= 0.45 && ny >= 0.29 && ny <= 0.71;
      const inLHoriz = nx >= 0.34 && nx <= 0.68 && ny >= 0.61 && ny <= 0.71;
      const distDot = Math.hypot(nx - 0.64, ny - 0.37);
      if (inLVert || inLHoriz || distDot <= 0.058) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = 255;
        continue;
      }

      // Diagonal Purple -> Blue -> Orange gradient
      const t = Math.max(0, Math.min(1, (nx + ny) * 0.52 - 0.04));
      let r, g, b;
      if (t < 0.52) {
        const u = t / 0.52;
        r = lerp(124, 37, u);
        g = lerp(58, 99, u);
        b = lerp(237, 235, u);
      } else {
        const u = (t - 0.52) / 0.48;
        r = lerp(37, 255, u);
        g = lerp(99, 122, u);
        b = lerp(235, 26, u);
      }
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(outPath, png);
}

generatePng(192, path.join(publicDir, 'icon-192.png'));
generatePng(512, path.join(publicDir, 'icon-512.png'));
console.log('Generated public/icon-192.png and public/icon-512.png');
