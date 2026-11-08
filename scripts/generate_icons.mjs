// scripts/generate_icons.mjs
// Gera os ícones PNG do PWA (192, 512 e maskable) sem dependências externas.
// Uso: node scripts/generate_icons.mjs

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public", "icons");
const SS = 3; // supersampling para suavizar bordas

// ── PNG encoder mínimo ───────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    scanlines[y * (stride + 1)] = 0; // filtro None
    rgba.copy(scanlines, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ── Desenho ──────────────────────────────────────────────────────────────────
function setPixel(data, width, x, y, [r, g, b, a = 255]) {
  if (x < 0 || y < 0 || x >= width || y >= width) return;
  const i = (y * width + x) * 4;
  data[i] = r;
  data[i + 1] = g;
  data[i + 2] = b;
  data[i + 3] = a;
}

function inRoundedRect(px, py, x, y, w, h, r) {
  if (px < x || px >= x + w || py < y || py >= y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

function fillRoundedRect(data, width, x, y, w, h, r, color) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(width, Math.ceil(x + w));
  const y1 = Math.min(width, Math.ceil(y + h));

  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      if (inRoundedRect(px + 0.5, py + 0.5, x, y, w, h, r)) {
        setPixel(data, width, px, py, color);
      }
    }
  }
}

function renderIcon(size, { maskable = false } = {}) {
  const w = size * SS;
  const data = new Uint8ClampedArray(w * w * 4);

  // Fundo com gradiente vertical (azul-noite → roxo).
  for (let y = 0; y < w; y += 1) {
    const t = y / (w - 1);
    const r = Math.round(26 + (45 - 26) * t);
    const g = Math.round(26 + (27 - 26) * t);
    const b = Math.round(46 + (78 - 46) * t);
    for (let x = 0; x < w; x += 1) {
      setPixel(data, w, x, y, [r, g, b, 255]);
    }
  }

  const scale = maskable ? 0.72 : 0.88;
  const cx = w / 2;
  const cy = w / 2;

  // Anel dourado.
  const ringRadius = w * 0.36 * scale;
  const ringThickness = Math.max(2, w * 0.024);
  for (let y = 0; y < w; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (Math.abs(dist - ringRadius) <= ringThickness / 2) {
        setPixel(data, w, x, y, [184, 134, 11, 255]);
      }
    }
  }

  // Cards sobrepostos.
  const cardW = w * 0.43 * scale;
  const cardH = w * 0.52 * scale;
  const radius = w * 0.045 * scale;

  // Card de trás (dourado).
  fillRoundedRect(
    data,
    w,
    cx - cardW / 2 + w * 0.075 * scale,
    cy - cardH / 2 - w * 0.055 * scale,
    cardW,
    cardH,
    radius,
    [184, 134, 11, 255],
  );

  // Card da frente (creme com borda dourada).
  const frontX = cx - cardW / 2 - w * 0.035 * scale;
  const frontY = cy - cardH / 2 + w * 0.04 * scale;
  fillRoundedRect(data, w, frontX, frontY, cardW, cardH, radius, [212, 165, 32, 255]);
  fillRoundedRect(
    data,
    w,
    frontX + ringThickness * 0.75,
    frontY + ringThickness * 0.75,
    cardW - ringThickness * 1.5,
    cardH - ringThickness * 1.5,
    Math.max(1, radius - ringThickness * 0.5),
    [253, 250, 243, 255],
  );

  // Linhas de "texto" no card da frente.
  const lineH = Math.max(2, w * 0.018);
  const lineX = frontX + cardW * 0.16;
  const lineW = cardW * 0.66;
  for (let i = 0; i < 3; i += 1) {
    const ly = frontY + cardH * (0.30 + i * 0.17);
    fillRoundedRect(data, w, lineX, ly, lineW * (i === 2 ? 0.6 : 1), lineH, lineH / 2, [154, 114, 9, 255]);
  }

  // Downsample (média SS×SS) para produzir bordas suaves.
  const out = Buffer.alloc(size * size * 4);
  const samples = SS * SS;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const i = ((y * SS + sy) * w + (x * SS + sx)) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          a += data[i + 3];
        }
      }
      const o = (y * size + x) * 4;
      out[o] = Math.round(r / samples);
      out[o + 1] = Math.round(g / samples);
      out[o + 2] = Math.round(b / samples);
      out[o + 3] = Math.round(a / samples);
    }
  }

  return encodePng(size, size, out);
}

mkdirSync(OUT_DIR, { recursive: true });

const icons = [
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "icon-maskable-512.png", size: 512, maskable: true },
];

for (const icon of icons) {
  const png = renderIcon(icon.size, { maskable: icon.maskable });
  const target = resolve(OUT_DIR, icon.name);
  writeFileSync(target, png);
  console.log(`✓ ${target} (${png.length} bytes)`);
}
