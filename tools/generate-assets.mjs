// 重新產生《星礦工坊》UI PNG 素材（扁平單色風；背景、面板、按鈕、進度條、金額底、遮罩）
// 11 張符號圖示為 game-icons.net 外部素材（CC BY 3.0），本腳本不產生也不覆寫 symbols/
// 執行：node tools/generate-assets.mjs
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SYMBOL_DIR = join(ROOT, 'assets', 'textures', 'slot53', 'symbols');
const UI_DIR = join(ROOT, 'assets', 'textures', 'slot53', 'ui');
mkdirSync(SYMBOL_DIR, { recursive: true });
mkdirSync(UI_DIR, { recursive: true });

// ── 基本色彩與畫布 ────────────────────────────────────────
function createCanvas(w, h) {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) };
}

function hex(value, alpha = 1) {
  let h = value.startsWith('#') ? value.slice(1) : value;
  if (h.length === 8) {
    const a = parseInt(h.slice(6, 8), 16) / 255;
    h = h.slice(0, 6);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), alpha * a];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), alpha];
}

function mixColor(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    a[3] + (b[3] - a[3]) * t,
  ];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function blendPixel(canvas, x, y, color, coverage) {
  if (x < 0 || y < 0 || x >= canvas.w || y >= canvas.h || coverage <= 0) {
    return;
  }
  const a = clamp01(color[3]) * coverage;
  if (a <= 0) {
    return;
  }
  const idx = (y * canvas.w + x) * 4;
  const data = canvas.data;
  const dstA = data[idx + 3] / 255;
  const outA = a + dstA * (1 - a);
  if (outA <= 0) {
    return;
  }
  for (let i = 0; i < 3; i += 1) {
    const src = color[i] / 255;
    const dst = data[idx + i] / 255;
    data[idx + i] = Math.round(((src * a + dst * dstA * (1 - a)) / outA) * 255);
  }
  data[idx + 3] = Math.round(outA * 255);
}

// ── SDF 圖形 ──────────────────────────────────────────────
function sdRoundRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rr = Math.min(r, w / 2, h / 2);
  const qx = Math.abs(px - cx) - (w / 2 - rr);
  const qy = Math.abs(py - cy) - (h / 2 - rr);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - rr;
}

function sdCircle(px, py, cx, cy, radius) {
  return Math.hypot(px - cx, py - cy) - radius;
}

function sdEllipse(px, py, cx, cy, rx, ry, rot) {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const k = Math.hypot(lx / rx, ly / ry);
  return (k - 1) * Math.min(rx, ry);
}

function fillSdf(canvas, bbox, sdfFn, color) {
  const x0 = Math.max(0, Math.floor(bbox.minX));
  const y0 = Math.max(0, Math.floor(bbox.minY));
  const x1 = Math.min(canvas.w - 1, Math.ceil(bbox.maxX));
  const y1 = Math.min(canvas.h - 1, Math.ceil(bbox.maxY));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const d = sdfFn(x + 0.5, y + 0.5);
      const coverage = clamp01(0.5 - d);
      if (coverage > 0) {
        blendPixel(canvas, x, y, color, coverage);
      }
    }
  }
}

function strokeSdf(canvas, bbox, sdfFn, width, color) {
  const half = width / 2;
  fillSdf(canvas, bbox, (px, py) => Math.abs(sdfFn(px, py)) - half, color);
}

function fillRoundRect(canvas, x, y, w, h, r, color) {
  fillSdf(
    canvas,
    { minX: x - 2, minY: y - 2, maxX: x + w + 2, maxY: y + h + 2 },
    (px, py) => sdRoundRect(px, py, x, y, w, h, r),
    color,
  );
}

function strokeRoundRect(canvas, x, y, w, h, r, width, color) {
  strokeSdf(
    canvas,
    { minX: x - width - 2, minY: y - width - 2, maxX: x + w + width + 2, maxY: y + h + width + 2 },
    (px, py) => sdRoundRect(px, py, x, y, w, h, r),
    width,
    color,
  );
}

function fillRoundRectGradient(canvas, x, y, w, h, r, topColor, bottomColor) {
  const x0 = Math.max(0, Math.floor(x - 2));
  const y0 = Math.max(0, Math.floor(y - 2));
  const x1 = Math.min(canvas.w - 1, Math.ceil(x + w + 2));
  const y1 = Math.min(canvas.h - 1, Math.ceil(y + h + 2));
  for (let py = y0; py <= y1; py += 1) {
    const t = clamp01((py + 0.5 - y) / h);
    const color = mixColor(topColor, bottomColor, t);
    for (let px = x0; px <= x1; px += 1) {
      const d = sdRoundRect(px + 0.5, py + 0.5, x, y, w, h, r);
      const coverage = clamp01(0.5 - d);
      if (coverage > 0) {
        blendPixel(canvas, px, py, color, coverage);
      }
    }
  }
}

function fillCircle(canvas, cx, cy, radius, color) {
  fillSdf(
    canvas,
    { minX: cx - radius - 2, minY: cy - radius - 2, maxX: cx + radius + 2, maxY: cy + radius + 2 },
    (px, py) => sdCircle(px, py, cx, cy, radius),
    color,
  );
}

function strokeCircle(canvas, cx, cy, radius, width, color) {
  strokeSdf(
    canvas,
    { minX: cx - radius - width - 2, minY: cy - radius - width - 2, maxX: cx + radius + width + 2, maxY: cy + radius + width + 2 },
    (px, py) => sdCircle(px, py, cx, cy, radius),
    width,
    color,
  );
}

function drawEllipse(canvas, cx, cy, rx, ry, rot, color, strokeWidth = 0) {
  const bound = Math.max(rx, ry) + strokeWidth + 2;
  const bbox = { minX: cx - bound, minY: cy - bound, maxX: cx + bound, maxY: cy + bound };
  if (strokeWidth > 0) {
    strokeSdf(canvas, bbox, (px, py) => sdEllipse(px, py, cx, cy, rx, ry, rot), strokeWidth, color);
  } else {
    fillSdf(canvas, bbox, (px, py) => sdEllipse(px, py, cx, cy, rx, ry, rot), color);
  }
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

function fillPolygon(canvas, points, color, samples = 3) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const x0 = Math.max(0, Math.floor(minX));
  const y0 = Math.max(0, Math.floor(minY));
  const x1 = Math.min(canvas.w - 1, Math.ceil(maxX));
  const y1 = Math.min(canvas.h - 1, Math.ceil(maxY));
  const total = samples * samples;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          if (pointInPolygon(px, py, points)) {
            hits += 1;
          }
        }
      }
      if (hits > 0) {
        blendPixel(canvas, x, y, color, hits / total);
      }
    }
  }
}

function strokeLine(canvas, x1, y1, x2, y2, width, color) {
  const half = width / 2;
  const minX = Math.min(x1, x2) - half - 2;
  const minY = Math.min(y1, y2) - half - 2;
  const maxX = Math.max(x1, x2) + half + 2;
  const maxY = Math.max(y1, y2) + half + 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy || 1;
  fillSdf(
    canvas,
    { minX, minY, maxX, maxY },
    (px, py) => {
      const t = clamp01(((px - x1) * dx + (py - y1) * dy) / lenSq);
      return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t)) - half;
    },
    color,
  );
}

function fillStar(canvas, cx, cy, outer, inner, points, rotation, color) {
  const pts = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (Math.PI * i) / points;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  fillPolygon(canvas, pts, color);
}

function sparkle(canvas, cx, cy, size, color) {
  fillPolygon(
    canvas,
    [
      [cx, cy - size],
      [cx + size * 0.24, cy - size * 0.24],
      [cx + size, cy],
      [cx + size * 0.24, cy + size * 0.24],
      [cx, cy + size],
      [cx - size * 0.24, cy + size * 0.24],
      [cx - size, cy],
      [cx - size * 0.24, cy - size * 0.24],
    ],
    color,
  );
}

// ── PNG 編碼 ──────────────────────────────────────────────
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

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(canvas) {
  const { w, h, data } = canvas;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < w * 4; x += 1) {
      raw[rowStart + 1 + x] = data[y * w * 4 + x];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function savePng(canvas, filePath) {
  writeFileSync(filePath, encodePng(canvas));
  console.log(`wrote ${filePath.slice(ROOT.length + 1)} (${canvas.w}x${canvas.h})`);
}

// ── 符號圖示：透明底、無名牌／無文字，圖形自動裁切置中填滿格子 ──
function fitCanvasToCell(src, size = 256, margin = 8) {
  let minX = src.w;
  let minY = src.h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < src.h; y += 1) {
    for (let x = 0; x < src.w; x += 1) {
      if (src.data[(y * src.w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return src;
  }
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const scale = Math.min((size - margin * 2) / w, (size - margin * 2) / h);
  const dstW = w * scale;
  const dstH = h * scale;
  const offsetX = (size - dstW) / 2;
  const offsetY = (size - dstH) / 2;
  const dst = createCanvas(size, size);
  for (let dy = 0; dy < size; dy += 1) {
    for (let dx = 0; dx < size; dx += 1) {
      const fx = minX + (dx + 0.5 - offsetX) / scale - 0.5;
      const fy = minY + (dy + 0.5 - offsetY) / scale - 0.5;
      if (fx < minX - 1 || fx > maxX + 1 || fy < minY - 1 || fy > maxY + 1) {
        continue;
      }
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      const taps = [
        [x0, y0, (1 - tx) * (1 - ty)],
        [x0 + 1, y0, tx * (1 - ty)],
        [x0, y0 + 1, (1 - tx) * ty],
        [x0 + 1, y0 + 1, tx * ty],
      ];
      for (const [px, py, wgt] of taps) {
        if (px < 0 || py < 0 || px >= src.w || py >= src.h) {
          continue;
        }
        const idx = (py * src.w + px) * 4;
        const sa = src.data[idx + 3] / 255;
        r += src.data[idx] * sa * wgt;
        g += src.data[idx + 1] * sa * wgt;
        b += src.data[idx + 2] * sa * wgt;
        a += sa * wgt;
      }
      if (a <= 0) {
        continue;
      }
      const di = (dy * size + dx) * 4;
      dst.data[di] = Math.round(r / a);
      dst.data[di + 1] = Math.round(g / a);
      dst.data[di + 2] = Math.round(b / a);
      dst.data[di + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  return dst;
}

function drawPlanet(canvas) {
  drawEllipse(canvas, 128, 102, 86, 27, -0.36, hex('#FFE08A'), 11);
  fillCircle(canvas, 128, 86, 48, hex('#B9A8FF'));
  fillCircle(canvas, 112, 68, 19, hex('#E4DCFF', 0.7));
  fillCircle(canvas, 148, 98, 8, hex('#7C62D8', 0.75));
  fillCircle(canvas, 118, 108, 6, hex('#7C62D8', 0.7));
  fillCircle(canvas, 136, 74, 4, hex('#7C62D8', 0.6));
  sparkle(canvas, 190, 46, 13, hex('#FFFFFF', 0.95));
  sparkle(canvas, 66, 58, 8, hex('#FFE88F', 0.9));
}

function drawShip(canvas) {
  fillPolygon(canvas, [[128, 34], [158, 94], [150, 140], [106, 140], [98, 94]], hex('#EAF4FF'));
  fillPolygon(canvas, [[128, 34], [142, 78], [114, 78]], hex('#9FD4FF'));
  fillPolygon(canvas, [[104, 100], [58, 142], [98, 144]], hex('#7FB0FF'));
  fillPolygon(canvas, [[152, 100], [198, 142], [158, 144]], hex('#7FB0FF'));
  fillRoundRect(canvas, 104, 138, 48, 14, 6, hex('#2B4C8F'));
  fillPolygon(canvas, [[110, 152], [146, 152], [128, 194]], hex('#FFB067'));
  fillPolygon(canvas, [[119, 152], [137, 152], [128, 176]], hex('#FFE88F'));
  fillCircle(canvas, 128, 82, 17, hex('#0B2A66'));
  fillCircle(canvas, 128, 82, 13, hex('#5CE1FF'));
  fillCircle(canvas, 123, 77, 5, hex('#FFFFFF', 0.85));
  fillCircle(canvas, 96, 124, 4, hex('#FFFFFF', 0.6));
  fillCircle(canvas, 160, 124, 4, hex('#FFFFFF', 0.6));
}

function drawRover(canvas) {
  // 天線
  strokeLine(canvas, 160, 82, 182, 44, 5, hex('#C9D4E3'));
  fillCircle(canvas, 182, 44, 8, hex('#FFE066'));
  // 車體
  fillRoundRect(canvas, 68, 80, 120, 56, 14, hex('#EAF4FF'));
  fillRoundRect(canvas, 78, 88, 100, 10, 5, hex('#12B88A'));
  fillRoundRect(canvas, 88, 62, 44, 26, 8, hex('#B9CFE0'));
  fillCircle(canvas, 128, 108, 13, hex('#2D3E58'));
  fillCircle(canvas, 128, 108, 6, hex('#5CE1FF'));
  fillRoundRect(canvas, 70, 126, 116, 10, 4, hex('#4E6A78'));
  // 輪子
  fillCircle(canvas, 88, 140, 25, hex('#1B2438'));
  fillCircle(canvas, 88, 140, 12, hex('#8FA3B8'));
  fillCircle(canvas, 168, 140, 25, hex('#1B2438'));
  fillCircle(canvas, 168, 140, 12, hex('#8FA3B8'));
  sparkle(canvas, 190, 70, 9, hex('#FFFFFF', 0.85));
}

function drawDrill(canvas) {
  fillRoundRect(canvas, 86, 40, 84, 36, 12, hex('#E2ECF7'));
  fillCircle(canvas, 106, 58, 6, hex('#7B8AA0'));
  fillCircle(canvas, 150, 58, 6, hex('#7B8AA0'));
  fillRoundRect(canvas, 112, 74, 32, 20, 4, hex('#B8C7D9'));
  fillPolygon(canvas, [[94, 92], [162, 92], [144, 168], [128, 198], [112, 168]], hex('#FFC287'));
  fillPolygon(canvas, [[98, 106], [158, 106], [153, 122], [101, 122]], hex('#C96A16'));
  fillPolygon(canvas, [[104, 130], [153, 130], [146, 148], [109, 148]], hex('#C96A16'));
  fillPolygon(canvas, [[112, 154], [144, 154], [136, 172], [120, 172]], hex('#C96A16'));
  strokeLine(canvas, 110, 102, 122, 178, 4, hex('#FFFFFF', 0.4));
  sparkle(canvas, 182, 56, 12, hex('#FFE88F', 0.95));
  sparkle(canvas, 74, 82, 8, hex('#FFFFFF', 0.85));
}

function drawCrystal(canvas) {
  fillPolygon(canvas, [[82, 64], [104, 96], [98, 152], [66, 152], [60, 98]], hex('#5ED3F0'));
  fillPolygon(canvas, [[82, 64], [92, 96], [88, 152], [76, 152], [72, 96]], hex('#C9F6FF', 0.8));
  fillPolygon(canvas, [[174, 64], [196, 98], [190, 152], [158, 152], [152, 96]], hex('#5ED3F0'));
  fillPolygon(canvas, [[174, 64], [184, 98], [180, 152], [168, 152], [164, 96]], hex('#C9F6FF', 0.8));
  fillPolygon(canvas, [[128, 32], [154, 82], [148, 152], [108, 152], [102, 82]], hex('#9BECFF'));
  fillPolygon(canvas, [[128, 32], [102, 82], [108, 152], [128, 152]], hex('#E8FBFF', 0.55));
  fillPolygon(canvas, [[128, 32], [154, 82], [148, 152], [128, 152]], hex('#5ED3F0', 0.55));
  sparkle(canvas, 188, 44, 11, hex('#FFFFFF', 0.95));
  sparkle(canvas, 66, 52, 8, hex('#C9F6FF', 0.9));
}

/** 金磚：梯形磚塊單體（含暗描邊、頂面、右側陰影與反光） */
function drawGoldBar(canvas, cx, cy, w, h, top, face, shade) {
  const halfW = w / 2;
  const halfH = h / 2;
  const dark = '#5E3A00';
  // 暗描邊底形，壓暗或縮小仍保有清楚輪廓
  fillPolygon(
    canvas,
    [
      [cx - halfW * 0.92, cy - halfH - 3],
      [cx + halfW * 0.92, cy - halfH - 3],
      [cx + halfW + 3, cy + halfH + 3],
      [cx - halfW - 3, cy + halfH + 3],
    ],
    hex(dark),
  );
  // 頂面
  fillPolygon(
    canvas,
    [
      [cx - halfW * 0.86, cy - halfH],
      [cx + halfW * 0.86, cy - halfH],
      [cx + halfW * 0.72, cy - halfH + h * 0.34],
      [cx - halfW * 0.72, cy - halfH + h * 0.34],
    ],
    hex(top),
  );
  // 正面
  fillPolygon(
    canvas,
    [
      [cx - halfW * 0.72, cy - halfH + h * 0.34],
      [cx + halfW * 0.72, cy - halfH + h * 0.34],
      [cx + halfW, cy + halfH],
      [cx - halfW, cy + halfH],
    ],
    hex(face),
  );
  // 右側陰影面
  fillPolygon(
    canvas,
    [
      [cx + halfW * 0.18, cy - halfH + h * 0.34],
      [cx + halfW * 0.72, cy - halfH + h * 0.34],
      [cx + halfW, cy + halfH],
      [cx + halfW * 0.28, cy + halfH],
    ],
    hex(shade),
  );
  strokeLine(canvas, cx - halfW * 0.52, cy - halfH + 3, cx + halfW * 0.12, cy - halfH + 3, 4, hex('#FFFFFF', 0.65));
}

/** 金礦：金磚堆（底二上一、階梯輪廓） */
function drawGold(canvas) {
  const top = '#FFE066';
  const face = '#F0B529';
  const shade = '#B97A08';
  const topTop = '#FFF2B0';
  const topFace = '#FFD24A';
  const topShade = '#C98B12';
  drawGoldBar(canvas, 88, 162, 74, 52, top, face, shade);
  drawGoldBar(canvas, 168, 162, 74, 52, top, face, shade);
  drawGoldBar(canvas, 128, 104, 82, 56, topTop, topFace, topShade);
  sparkle(canvas, 60, 60, 11, hex('#FFFFFF', 0.95));
  sparkle(canvas, 194, 82, 9, hex('#FFE88F', 0.9));
  sparkle(canvas, 208, 132, 6, hex('#FFFFFF', 0.85));
}

/** 銀礦：單塊切角大銀錠＋菱形印記（與金磚堆明顯不同形） */
function drawSilver(canvas) {
  // 暗描邊底形
  fillPolygon(
    canvas,
    [[46, 88], [210, 88], [224, 122], [202, 186], [184, 198], [72, 198], [54, 186], [32, 122]],
    hex('#44566F'),
  );
  // 頂面
  fillPolygon(canvas, [[64, 92], [192, 92], [204, 116], [52, 116]], hex('#F4F9FF'));
  // 正面主體
  fillPolygon(canvas, [[52, 116], [204, 116], [186, 184], [70, 184]], hex('#C9D8EC'));
  // 左側亮面
  fillPolygon(canvas, [[52, 116], [104, 116], [98, 184], [70, 184]], hex('#E8F1FF'));
  // 右側暗面
  fillPolygon(canvas, [[156, 116], [204, 116], [186, 184], [160, 184]], hex('#8DA2BF'));
  // 底部切面
  fillPolygon(canvas, [[70, 172], [186, 172], [186, 184], [70, 184]], hex('#7C90AC'));
  // 中央菱形印記
  fillPolygon(canvas, [[128, 128], [152, 150], [128, 172], [104, 150]], hex('#6F86A6'));
  fillPolygon(canvas, [[128, 137], [142, 150], [128, 163], [114, 150]], hex('#FFFFFF', 0.85));
  strokeLine(canvas, 72, 96, 184, 96, 4, hex('#FFFFFF', 0.85));
  sparkle(canvas, 60, 58, 12, hex('#FFFFFF', 0.95));
  sparkle(canvas, 198, 72, 9, hex('#CFE8FF', 0.9));
  sparkle(canvas, 212, 154, 6, hex('#FFFFFF', 0.85));
}

/** 銅礦礦脈：暗底描邊＋銅橙主線＋亮銅反光（折線段） */
function drawCopperVein(canvas, points, width) {
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    strokeLine(canvas, x1, y1, x2, y2, width + 6, hex('#2A1B12'));
  }
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    strokeLine(canvas, x1, y1, x2, y2, width, hex('#F08A45'));
  }
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    strokeLine(canvas, x1, y1, x2, y2, Math.max(3, width * 0.42), hex('#FFC58F', 0.9));
  }
}

/** 銅色礦粒：不規則多邊形銅塊＋暗描邊＋亮面 */
function drawCopperNugget(canvas, cx, cy, size, rotation) {
  const ring = (scale) => {
    const pts = [];
    for (let i = 0; i < 6; i += 1) {
      const r = size * scale * (i % 2 === 0 ? 1 : 0.78);
      const a = rotation + (Math.PI * 2 * i) / 6;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return pts;
  };
  const inner = ring(1);
  fillPolygon(canvas, ring(1.24), hex('#2A1B12'));
  fillPolygon(canvas, inner, hex('#D97736'));
  fillPolygon(canvas, [inner[0], inner[1], [cx, cy], inner[5]], hex('#F5A15F'));
  fillPolygon(canvas, [[cx, cy], inner[2], inner[3]], hex('#FFD0A6', 0.7));
}

/** 銅礦：不規則多邊形深灰岩塊＋明亮銅橙礦脈與銅色礦粒（壓暗仍可辨形狀與礦脈） */
function drawCopper(canvas) {
  // 外輪廓暗描邊（不規則九邊形岩塊，與金磚梯形、銀錠規則形、水晶尖簇不同）
  fillPolygon(
    canvas,
    [[34, 120], [68, 54], [126, 28], [190, 48], [226, 102], [210, 170], [160, 210], [90, 204], [46, 168]],
    hex('#1C2029'),
  );
  // 岩塊主體（深灰但不至於全黑）
  fillPolygon(
    canvas,
    [[46, 122], [76, 66], [126, 42], [180, 60], [212, 106], [198, 162], [154, 196], [96, 190], [58, 160]],
    hex('#5F697D'),
  );
  // 多邊形切面：左上亮面、右側中暗面、底部暗面
  fillPolygon(canvas, [[76, 66], [126, 42], [180, 60], [150, 96], [96, 104], [58, 132]], hex('#7C879D'));
  fillPolygon(canvas, [[180, 60], [212, 106], [198, 162], [168, 140], [150, 96]], hex('#4C5568'));
  fillPolygon(
    canvas,
    [[58, 160], [96, 190], [154, 196], [198, 162], [168, 140], [100, 144]],
    hex('#444D5F'),
  );
  // 岩石稜線與亮邊
  strokeLine(canvas, 76, 66, 126, 42, 4, hex('#A7B2C6', 0.7));
  strokeLine(canvas, 126, 42, 180, 60, 4, hex('#909DB4', 0.6));
  strokeLine(canvas, 58, 132, 96, 104, 4, hex('#2F3646', 0.75));
  strokeLine(canvas, 96, 104, 150, 96, 4, hex('#2F3646', 0.7));
  strokeLine(canvas, 150, 96, 168, 140, 4, hex('#2F3646', 0.75));
  strokeLine(canvas, 168, 140, 100, 144, 4, hex('#2F3646', 0.65));
  // 明亮銅橙礦脈（主脈、分支、左上支脈、底部分支）
  drawCopperVein(canvas, [[68, 150], [96, 128], [122, 136], [148, 108], [174, 100], [198, 118]], 8);
  drawCopperVein(canvas, [[122, 136], [134, 162], [160, 170], [172, 182]], 5);
  drawCopperVein(canvas, [[96, 128], [92, 100], [114, 82]], 5);
  drawCopperVein(canvas, [[96, 190], [110, 172], [134, 162]], 4);
  // 鑲嵌銅色礦粒
  drawCopperNugget(canvas, 86, 108, 11, 0.35);
  drawCopperNugget(canvas, 162, 132, 12, 0.9);
  drawCopperNugget(canvas, 126, 78, 9, 0.2);
  drawCopperNugget(canvas, 150, 178, 10, 0.6);
  drawCopperNugget(canvas, 74, 172, 7, 0.5);
  // 星點反光
  sparkle(canvas, 52, 70, 9, hex('#FFFFFF', 0.9));
  sparkle(canvas, 208, 92, 7, hex('#FFD0A6', 0.9));
}

function drawWild(canvas) {
  fillStar(canvas, 128, 92, 70, 30, 8, Math.PI / 8, hex('#FFE066', 0.9));
  strokeCircle(canvas, 128, 92, 54, 7, hex('#FFE066'));
  fillCircle(canvas, 128, 92, 42, hex('#FF4D94'));
  fillCircle(canvas, 128, 92, 28, hex('#FFC1DC'));
  fillCircle(canvas, 128, 92, 14, hex('#FFFFFF'));
  sparkle(canvas, 188, 44, 12, hex('#FFE066', 0.95));
  sparkle(canvas, 66, 52, 9, hex('#FFFFFF', 0.9));
  sparkle(canvas, 196, 132, 8, hex('#FFE066', 0.85));
}

/** SCATTER：環形傳送門（厚外環＋發光內環＋深色門洞＋漩渦） */
function drawScatter(canvas) {
  const cx = 128;
  const cy = 116;
  // 外環暗邊
  strokeCircle(canvas, cx, cy, 68, 22, hex('#0B1440'));
  // 外環主體與亮邊
  strokeCircle(canvas, cx, cy, 68, 14, hex('#4F8FFF'));
  strokeCircle(canvas, cx, cy, 68, 6, hex('#5CE1FF'));
  // 內圈發光環
  strokeCircle(canvas, cx, cy, 51, 6, hex('#B7F4FF'));
  // 門洞（深色虛空）
  fillCircle(canvas, cx, cy, 46, hex('#120C4A'));
  // 漩渦
  drawEllipse(canvas, cx, cy, 35, 18, 0.55, hex('#8B7BFF'), 5);
  drawEllipse(canvas, cx, cy, 25, 12, -0.65, hex('#5CE1FF'), 4);
  fillCircle(canvas, cx, cy, 9, hex('#E6FEFF'));
  // 四角能量刻度
  sparkle(canvas, 54, 46, 11, hex('#5CE1FF', 0.95));
  sparkle(canvas, 202, 52, 9, hex('#B7F4FF', 0.9));
  sparkle(canvas, 198, 188, 8, hex('#FFFFFF', 0.85));
  sparkle(canvas, 52, 178, 7, hex('#8B7BFF', 0.9));
}

function drawMoney(canvas) {
  fillCircle(canvas, 128, 88, 56, hex('#F5C531'));
  strokeCircle(canvas, 128, 88, 56, 7, hex('#B98500'));
  strokeCircle(canvas, 128, 88, 46, 4, hex('#FFE88F'));
  fillStar(canvas, 128, 88, 31, 13, 5, -Math.PI / 2, hex('#A66E00'));
  fillCircle(canvas, 108, 64, 10, hex('#FFFFFF', 0.4));
  sparkle(canvas, 190, 44, 12, hex('#FFFFFF', 0.95));
  sparkle(canvas, 66, 58, 8, hex('#FFE88F', 0.9));
  sparkle(canvas, 196, 134, 8, hex('#FFE88F', 0.85));
}

// ── 符號圖示 ──────────────────────────────────────────────
// 11 張 symbol_*.png 為 game-icons.net 外部素材（CC BY 3.0，作者 Lorc／Delapouite／Willdabeast），
// 由素材包替換並记录在 tools/symbol-icons-manifest.json；本腳本刻意不寫入 symbols/，避免覆蓋外部圖示。
// 以下 drawPlanet…drawMoney 等舊程序繪製函式僅保留參考，不再輸出檔案。

// ── UI 換皮：扁平單色風調色盤（無漸層、無高光、無立體浮雕）──
const UI_COLORS = {
  bg: '#10162E',
  panel: '#182040',
  border: '#33406E',
  accent: '#DEB969',
  text: '#F4F7FF',
  textSecondary: '#9FB2DB',
};
const UI_RADIUS = 16;

// ── UI：背景 1280×720（純色深藍＋少量低調小星點）──────────
function buildBackground() {
  const width = 1280;
  const height = 720;
  const canvas = createCanvas(width, height);
  const base = hex(UI_COLORS.bg);
  for (let i = 0; i < canvas.data.length; i += 4) {
    canvas.data[i] = base[0];
    canvas.data[i + 1] = base[1];
    canvas.data[i + 2] = base[2];
    canvas.data[i + 3] = 255;
  }
  let state = 0x5f3759df;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const colors = [UI_COLORS.text, UI_COLORS.textSecondary, UI_COLORS.accent];
  // 少量低調小星點，不做星雲漸層與大十字閃光
  for (let i = 0; i < 72; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const radius = 0.4 + rand() * 0.8;
    const alpha = 0.12 + rand() * 0.28;
    const color = hex(colors[Math.floor(rand() * colors.length)], alpha);
    fillCircle(canvas, x, y, radius, color);
  }
  return canvas;
}
savePng(buildBackground(), join(UI_DIR, 'bg_stars.png'));

// ── UI：9-slice 扁平面板與按鈕（純色填滿＋細邊框＋圓角統一 16）──
function makeFlatPanel(fileName, size, radius, fill, border, borderWidth) {
  const canvas = createCanvas(size, size);
  const inset = borderWidth / 2 + 1;
  fillRoundRect(canvas, inset, inset, size - inset * 2, size - inset * 2, radius, hex(fill));
  strokeRoundRect(canvas, inset, inset, size - inset * 2, size - inset * 2, radius, borderWidth, hex(border));
  savePng(canvas, join(UI_DIR, fileName));
}

makeFlatPanel('panel_panel.png', 96, UI_RADIUS, UI_COLORS.panel, UI_COLORS.border, 2);
makeFlatPanel('panel_alt.png', 96, UI_RADIUS, UI_COLORS.panel, UI_COLORS.border, 2);
makeFlatPanel('panel_overlay.png', 96, UI_RADIUS, UI_COLORS.panel, UI_COLORS.border, 2);
// 盤面框：3px 金色細框，深藍底，不做粗金框與漸層
makeFlatPanel('panel_frame.png', 128, UI_RADIUS, UI_COLORS.bg, UI_COLORS.accent, 3);

function makeFlatButton(fileName, fill, border) {
  const size = 96;
  const canvas = createCanvas(size, size);
  fillRoundRect(canvas, 2, 2, size - 4, size - 4, UI_RADIUS, hex(fill));
  strokeRoundRect(canvas, 2, 2, size - 4, size - 4, UI_RADIUS, 2, hex(border));
  savePng(canvas, join(UI_DIR, fileName));
}

// 一般按鈕：深藍底＋淺邊框；按下與停用只差明暗
makeFlatButton('button_normal.png', UI_COLORS.panel, UI_COLORS.border);
makeFlatButton('button_pressed.png', '#121A36', '#2A355C');
makeFlatButton('button_disabled.png', '#131A32', '#263052');
// 主要（開始）按鈕：金底深字（文字色維持 #1F1500）；按下/停用只差明暗
makeFlatButton('button_primary_normal.png', UI_COLORS.accent, UI_COLORS.accent);
makeFlatButton('button_primary_pressed.png', '#B89952', '#B89952');
makeFlatButton('button_primary_disabled.png', '#6F6650', '#6F6650');

// ── UI：高亮框 256×256（扁平金色細框；目前已改用符號脈動，保留素材）──
function buildHighlight() {
  const size = 256;
  const canvas = createCanvas(size, size);
  strokeRoundRect(canvas, 18, 18, size - 36, size - 36, UI_RADIUS, 4, hex(UI_COLORS.accent));
  savePng(canvas, join(UI_DIR, 'highlight_frame.png'));
}
buildHighlight();

// ── UI：進度條底與填充 48×16（9-slice border 8，扁平單色）──
function buildProgress(fileName, fill, border) {
  const canvas = createCanvas(48, 16);
  fillRoundRect(canvas, 1, 1, 46, 14, 7, hex(fill));
  strokeRoundRect(canvas, 1, 1, 46, 14, 7, 2, hex(border));
  savePng(canvas, join(UI_DIR, fileName));
}
buildProgress('progress_bar_bg.png', UI_COLORS.bg, UI_COLORS.border);
buildProgress('progress_fill.png', UI_COLORS.accent, UI_COLORS.accent);

// ── UI：遮罩 64×64（半透明黑）────────────────────────────
{
  const canvas = createCanvas(64, 64);
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const idx = (y * 64 + x) * 4;
      canvas.data[idx] = 0;
      canvas.data[idx + 1] = 0;
      canvas.data[idx + 2] = 0;
      canvas.data[idx + 3] = 195;
    }
  }
  savePng(canvas, join(UI_DIR, 'mask.png'));
}

// ── UI：Scatter 期待垂直能量通道 PNG 資產（純 PNG/Sprite，不用 Graphics）──
const FX_CYAN_RGB = [53, 224, 255];
const FX_CYAN_LIGHT_RGB = [230, 252, 255];
const FX_DEEP_BLUE_RGB = [14, 58, 102];
const FX_PURPLE_RGB = [176, 118, 255];
const FX_GOLD_RGB = [255, 210, 122];
const FX_GOLD_LIGHT_RGB = [255, 247, 214];
const FX_GOLD_DEEP_RGB = [122, 78, 18];

function fxLerp(a, b, t) {
  return a + (b - a) * t;
}

function fxMix(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [fxLerp(a[0], b[0], k), fxLerp(a[1], b[1], k), fxLerp(a[2], b[2], k)];
}

function fxSmooth(v) {
  const k = Math.max(0, Math.min(1, v));
  return k * k * (3 - 2 * k);
}

function makeFxCanvas(w, h, colorAt) {
  const canvas = createCanvas(w, h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [r, g, b, a] = colorAt(x, y);
      const idx = (y * w + x) * 4;
      canvas.data[idx] = Math.round(Math.max(0, Math.min(255, r)));
      canvas.data[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      canvas.data[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      canvas.data[idx + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  return canvas;
}

function fxCurtainColorAt(x, y, w, h, deep, bright) {
  const nx = ((x + 0.5) / w) * 2 - 1;
  const ny = ((y + 0.5) / h) * 2 - 1;
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const edgeFadeX = 1 - fxSmooth((ax - 0.84) / 0.16);
  const edgeFadeY = 1 - fxSmooth((ay - 0.86) / 0.14);
  const edgeFade = edgeFadeX * edgeFadeY;
  const side = Math.exp(-Math.pow((ax - 0.72) / 0.18, 2));
  const vert = Math.exp(-Math.pow((ay - 0.8) / 0.16, 2));
  const strength = Math.max(0, Math.min(1, side * 0.75 + vert * 0.55));
  const alpha = (0.1 + 0.55 * side + 0.42 * vert) * edgeFade;
  const rgb = fxMix(deep, bright, strength);
  return [rgb[0], rgb[1], rgb[2], alpha];
}

function buildFxCurtain() {
  const w = 160;
  const h = 512;
  const canvas = makeFxCanvas(w, h, (x, y) => fxCurtainColorAt(x, y, w, h, FX_DEEP_BLUE_RGB, FX_CYAN_RGB));
  savePng(canvas, join(UI_DIR, 'fx_curtain.png'));
  const flash = makeFxCanvas(w, h, (x, y) =>
    fxCurtainColorAt(x, y, w, h, FX_GOLD_DEEP_RGB, FX_GOLD_LIGHT_RGB),
  );
  savePng(flash, join(UI_DIR, 'fx_warm_flash.png'));
}

function buildFxStreak() {
  const w = 16;
  const h = 96;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const v = (y + 0.5) / h;
    const cross = Math.exp(-Math.pow(nx / 0.34, 2));
    const ends = Math.pow(Math.sin(Math.PI * v), 1.6);
    return [FX_CYAN_LIGHT_RGB[0], FX_CYAN_LIGHT_RGB[1], FX_CYAN_LIGHT_RGB[2], 0.85 * cross * ends];
  });
  savePng(canvas, join(UI_DIR, 'fx_streak.png'));
}

function fxRailColorAt(x, y, w, h, haloColor, coreColor) {
  const ny = ((y + 0.5) / h) * 2 - 1;
  const halo = Math.exp(-Math.pow(ny / 0.5, 2));
  const core = Math.exp(-Math.pow(ny / 0.18, 2));
  const rgb = fxMix(haloColor, coreColor, Math.min(1, core * 1.15));
  const alpha = Math.max(0, Math.min(1, 0.55 * halo + 0.75 * core));
  return [rgb[0], rgb[1], rgb[2], alpha];
}

function buildFxRails() {
  const w = 32;
  const h = 16;
  savePng(
    makeFxCanvas(w, h, (x, y) => fxRailColorAt(x, y, w, h, FX_CYAN_RGB, [246, 253, 255])),
    join(UI_DIR, 'fx_rail_cyan.png'),
  );
  savePng(
    makeFxCanvas(w, h, (x, y) => fxRailColorAt(x, y, w, h, FX_PURPLE_RGB, FX_CYAN_LIGHT_RGB)),
    join(UI_DIR, 'fx_rail_purple.png'),
  );
  savePng(
    makeFxCanvas(w, h, (x, y) => fxRailColorAt(x, y, w, h, FX_CYAN_RGB, FX_CYAN_LIGHT_RGB)),
    join(UI_DIR, 'fx_arc_line.png'),
  );
}

function fxCometColorAt(x, y, w, h, haloColor, coreColor) {
  const nx = ((x + 0.5) / w) * 2 - 1;
  const v = (y + 0.5) / h; // 0 尾端 → 1 頭端（圖片下方為頭）
  const tailFade = Math.pow(v, 2.0);
  const halo = Math.exp(-Math.pow(nx / 0.65, 2));
  const core = Math.exp(-Math.pow(nx / 0.2, 2));
  const head = Math.exp(-Math.pow((v - 0.92) / 0.1, 2)) * Math.exp(-Math.pow(nx / 0.55, 2));
  const alpha = Math.max(0, Math.min(1, tailFade * (0.35 * halo + 0.55 * core) + 0.85 * head));
  const rgb = fxMix(haloColor, coreColor, Math.min(1, core * 0.9 + head * 0.5));
  return [rgb[0], rgb[1], rgb[2], alpha];
}

function buildFxComets() {
  const w = 32;
  const h = 128;
  savePng(
    makeFxCanvas(w, h, (x, y) => fxCometColorAt(x, y, w, h, FX_CYAN_RGB, [246, 253, 255])),
    join(UI_DIR, 'fx_comet_cyan.png'),
  );
  savePng(
    makeFxCanvas(w, h, (x, y) => fxCometColorAt(x, y, w, h, FX_PURPLE_RGB, FX_CYAN_LIGHT_RGB)),
    join(UI_DIR, 'fx_comet_purple.png'),
  );
}

function buildFxPort() {
  const w = 128;
  const h = 48;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const d = Math.sqrt(Math.pow(nx / 0.95, 2) + Math.pow(ny / 0.88, 2));
    const halo = Math.exp(-d * d * 1.6);
    const core = Math.exp(-(Math.pow(nx / 0.45, 2) + Math.pow(ny / 0.32, 2)) * 2.5);
    const slit = Math.exp(-Math.pow(ny / 0.12, 2)) * Math.exp(-Math.pow(nx / 0.8, 4));
    const edge = (1 - fxSmooth((Math.abs(nx) - 0.86) / 0.14)) * (1 - fxSmooth((Math.abs(ny) - 0.84) / 0.16));
    const alpha = Math.max(0, Math.min(1, 0.55 * halo + 0.75 * core + 0.35 * slit)) * edge;
    const rgb = fxMix(FX_CYAN_RGB, FX_CYAN_LIGHT_RGB, Math.min(1, core + slit * 0.8));
    return [rgb[0], rgb[1], rgb[2], alpha];
  });
  savePng(canvas, join(UI_DIR, 'fx_port.png'));
}

function buildFxParticles() {
  const w = 32;
  const h = 32;
  const make = (haloColor, coreColor) =>
    makeFxCanvas(w, h, (x, y) => {
      const nx = ((x + 0.5) / w) * 2 - 1;
      const ny = ((y + 0.5) / h) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const halo = Math.exp(-r * r * 3.0);
      const core = Math.exp(-r * r * 18);
      const spark =
        Math.exp(-Math.pow(nx / 0.07, 2)) * Math.exp(-Math.pow(ny / 0.75, 2)) +
        Math.exp(-Math.pow(ny / 0.07, 2)) * Math.exp(-Math.pow(nx / 0.75, 2));
      const edge = 1 - fxSmooth((r - 0.82) / 0.18);
      const alpha = Math.max(0, Math.min(1, 0.45 * halo + 0.9 * core + 0.4 * spark)) * edge;
      const rgb = fxMix(haloColor, coreColor, Math.min(1, core * 1.4 + spark * 0.5));
      return [rgb[0], rgb[1], rgb[2], alpha];
    });
  savePng(make(FX_CYAN_RGB, FX_CYAN_LIGHT_RGB), join(UI_DIR, 'fx_particle_cyan.png'));
  savePng(make(FX_PURPLE_RGB, FX_CYAN_LIGHT_RGB), join(UI_DIR, 'fx_particle_purple.png'));
}

buildFxCurtain();
buildFxStreak();
buildFxRails();
buildFxComets();
buildFxPort();
buildFxParticles();

// ── UI：免費遊戲報獎畫面 PNG 資產（全 PNG Sprite，不用 Graphics）──
const FG_GOLD_RGB = [222, 185, 105];
const FG_GOLD_LIGHT_RGB = [255, 231, 168];
const FG_GOLD_PALE_RGB = [255, 247, 214];
const FG_NAVY_RGB = [8, 12, 28];

function buildFgCardBg() {
  // 9-slice border 32：深藍半透明底板（alpha 0.95：壓住中央 SCATTER 干擾、仍保留些微星盤層次）
  const canvas = createCanvas(128, 128);
  fillRoundRect(canvas, 2, 2, 124, 124, 20, hex('#0C1838', 0.95));
  savePng(canvas, join(UI_DIR, 'fg_card_bg.png'));
}

function buildFgCardBorder() {
  // 9-slice border 32：透明底＋雙層細金邊
  const canvas = createCanvas(128, 128);
  strokeRoundRect(canvas, 3, 3, 122, 122, 20, 2, hex('#DEB969', 0.95));
  strokeRoundRect(canvas, 10, 10, 108, 108, 15, 1.5, hex('#B9975A', 0.8));
  savePng(canvas, join(UI_DIR, 'fg_card_border.png'));
}

function buildFgCorner() {
  // 菱形飾角 40×40
  const canvas = createCanvas(40, 40);
  strokeLine(canvas, 20, 5, 35, 20, 2.4, hex('#DEB969', 0.95));
  strokeLine(canvas, 35, 20, 20, 35, 2.4, hex('#DEB969', 0.95));
  strokeLine(canvas, 20, 35, 5, 20, 2.4, hex('#DEB969', 0.95));
  strokeLine(canvas, 5, 20, 20, 5, 2.4, hex('#DEB969', 0.95));
  fillPolygon(
    canvas,
    [
      [20, 12],
      [28, 20],
      [20, 28],
      [12, 20],
    ],
    hex('#DEB969', 0.9),
  );
  fillCircle(canvas, 20, 20, 3, hex('#FFF4CF'));
  savePng(canvas, join(UI_DIR, 'fg_corner.png'));
}

function buildFgGoldLine() {
  // 左右漸隱金線 256×8
  const w = 256;
  const h = 8;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = (x + 0.5) / w;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const fade = Math.pow(Math.sin(Math.PI * nx), 1.4);
    const band = Math.exp(-Math.pow(ny / 0.32, 2));
    return [FG_GOLD_LIGHT_RGB[0], FG_GOLD_LIGHT_RGB[1], FG_GOLD_LIGHT_RGB[2], fade * band * 0.95];
  });
  savePng(canvas, join(UI_DIR, 'fg_gold_line.png'));
}

function buildFgStarDisc() {
  // 星盤 360×360：同心環＋刻度＋星芒
  const canvas = createCanvas(360, 360);
  const cx = 180;
  const cy = 180;
  fillCircle(canvas, cx, cy, 124, hex('#0F2A5A', 0.22));
  strokeCircle(canvas, cx, cy, 150, 2, hex('#DEB969', 0.45));
  strokeCircle(canvas, cx, cy, 138, 1.5, hex('#5CE1FF', 0.32));
  strokeCircle(canvas, cx, cy, 96, 1.5, hex('#DEB969', 0.3));
  strokeCircle(canvas, cx, cy, 54, 1.2, hex('#5CE1FF', 0.26));
  for (let i = 0; i < 12; i += 1) {
    const a = (i * Math.PI) / 6;
    const major = i % 3 === 0;
    strokeLine(
      canvas,
      cx + Math.cos(a) * 100,
      cy + Math.sin(a) * 100,
      cx + Math.cos(a) * 148,
      cy + Math.sin(a) * 148,
      major ? 2.4 : 1.2,
      hex(major ? '#DEB969' : '#9FB2DB', major ? 0.55 : 0.35),
    );
  }
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    fillStar(canvas, cx + Math.cos(a) * 118, cy + Math.sin(a) * 118, 7, 2.8, 4, a, hex('#FFE7A8', 0.8));
  }
  sparkle(canvas, cx, cy, 14, hex('#FFF4CF', 0.85));
  savePng(canvas, join(UI_DIR, 'fg_star_disc.png'));
}

function buildFgVignette() {
  // 1280×720 暗角／遮罩：盤面徑向暗角、右側免費遊戲面板較淺、其餘深遮罩
  const w = 1280;
  const h = 720;
  const canvas = createCanvas(w, h);
  const boardCx = 640 - 142; // 盤面框中央（畫布像素，y 向下）
  const boardCy = 360 - 17;
  const halfW = 391;
  const halfH = 233;
  const panelCx = 640 + 486;
  const panelCy = 360 - (17 + 129);
  const panelHalfW = 130;
  const panelHalfH = 122;
  const deep = 0.8;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      let alpha = deep;
      const dx = px - boardCx;
      const dy = py - boardCy;
      const edge = Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);
      if (edge <= 1.08) {
        const r = Math.min(1, Math.hypot(dx / halfW, dy / halfH));
        const radial = 0.08 + 0.8 * fxSmooth(r);
        const blend = 1 - fxSmooth((edge - 0.98) / 0.1);
        alpha = radial * blend + deep * (1 - blend);
      }
      const pdx = Math.max(Math.abs(px - panelCx) - panelHalfW, 0);
      const pdy = Math.max(Math.abs(py - panelCy) - panelHalfH, 0);
      const panelMask = 1 - fxSmooth(Math.hypot(pdx, pdy) / 18);
      if (panelMask > 0) {
        alpha = alpha * (1 - panelMask) + 0.34 * panelMask;
      }
      const idx = (y * w + x) * 4;
      canvas.data[idx] = FG_NAVY_RGB[0];
      canvas.data[idx + 1] = FG_NAVY_RGB[1];
      canvas.data[idx + 2] = FG_NAVY_RGB[2];
      canvas.data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  savePng(canvas, join(UI_DIR, 'fg_vignette.png'));
}

function buildFgStardust() {
  // 星塵 24×24
  const w = 24;
  const h = 24;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const r = Math.hypot(nx, ny);
    const halo = Math.exp(-r * r * 3.2);
    const core = Math.exp(-r * r * 16);
    const rgb = fxMix(FG_GOLD_RGB, FG_GOLD_PALE_RGB, Math.min(1, core * 1.3));
    return [rgb[0], rgb[1], rgb[2], Math.min(1, 0.45 * halo + 0.85 * core)];
  });
  savePng(canvas, join(UI_DIR, 'fg_stardust.png'));
}

function buildFgStarTrail() {
  // 星軌發光細條 64×16（可拉伸）
  const w = 64;
  const h = 16;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = (x + 0.5) / w;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const ends = Math.pow(Math.sin(Math.PI * nx), 0.9);
    const halo = Math.exp(-Math.pow(ny / 0.55, 2));
    const core = Math.exp(-Math.pow(ny / 0.2, 2));
    const rgb = fxMix(FG_GOLD_RGB, FG_GOLD_PALE_RGB, Math.min(1, core));
    return [rgb[0], rgb[1], rgb[2], Math.min(1, ends * (0.45 * halo + 0.6 * core))];
  });
  savePng(canvas, join(UI_DIR, 'fg_star_trail.png'));
}

function buildFgSweep() {
  // 掃光條 64×320（斜向柔光）
  const w = 64;
  const h = 320;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const slant = nx + ny * 0.35;
    const band = Math.exp(-Math.pow(slant / 0.28, 2));
    const vert = 1 - fxSmooth((Math.abs(ny) - 0.82) / 0.18);
    const rgb = fxMix(FG_GOLD_LIGHT_RGB, [255, 255, 255], Math.min(1, band * 0.6));
    return [rgb[0], rgb[1], rgb[2], Math.min(1, band * vert * 0.8)];
  });
  savePng(canvas, join(UI_DIR, 'fg_sweep.png'));
}

function buildFgGoldDot() {
  // 飛入金點 32×32
  const w = 32;
  const h = 32;
  const canvas = makeFxCanvas(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const r = Math.hypot(nx, ny);
    const halo = Math.exp(-r * r * 3);
    const core = Math.exp(-r * r * 18);
    const rgb = fxMix(FG_GOLD_RGB, FG_GOLD_PALE_RGB, Math.min(1, core * 1.4));
    return [rgb[0], rgb[1], rgb[2], Math.min(1, 0.5 * halo + 0.9 * core)];
  });
  savePng(canvas, join(UI_DIR, 'fg_gold_dot.png'));
}

function buildFgCapsule() {
  // 9-slice border 20：膠囊底（觸發派彩／待機提示共用）
  const canvas = createCanvas(96, 48);
  fillRoundRect(canvas, 2, 2, 92, 44, 22, hex('#0C1838', 0.88));
  strokeRoundRect(canvas, 2, 2, 92, 44, 22, 1.6, hex('#DEB969', 0.85));
  savePng(canvas, join(UI_DIR, 'fg_capsule.png'));
}

buildFgCardBg();
buildFgCardBorder();
buildFgCorner();
buildFgGoldLine();
buildFgStarDisc();
buildFgVignette();
buildFgStardust();
buildFgStarTrail();
buildFgSweep();
buildFgGoldDot();
buildFgCapsule();

console.log('done.');
