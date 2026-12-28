// 產生 Cocos Creator 3.8.8 Auto Atlas（.pac）設定與 PNG .meta 的 packable 標記
// - 符號圖（symbols/）打包成一個自動圖集（max 2048×2048，讓 11 張 256×256 符號合成單頁）
// - UI 圖（ui/）打包成一個自動圖集（max 1024×1024）；超過圖集上限的大圖（bg_stars、fg_vignette）設 packable=false 獨立不進圖集
// - removeTextureInBundle／removeImageInBundle／removeSpriteAtlasInBundle=true（Cocos 3.8.8 預設值）：
//   已確認沒有任何程式直接讀原圖／Texture2D，但 3.8.8 遇到 prefab/scene 靜態引用碎圖時仍會發出
//   use_image_in_atlas 警告並把原圖留在 bundle（double retention，執行期不會載入）；旗標維持預設 true
// - 9-slice border 保留在各 PNG 的 SpriteFrame userData，Auto Atlas 打包後會沿用
// 執行：node tools/build-atlas.mjs
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEX_ROOT = join(ROOT, 'assets', 'textures', 'slot53');

function makeUuid(seed) {
  const h = createHash('sha256').update(seed).digest('hex').slice(0, 32).split('');
  h[12] = '4';
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function buildAtlasConfig(maxWidth, maxHeight) {
  return {
    maxWidth,
    maxHeight,
    padding: 2,
    allowRotation: false,
    forceSquared: false,
    powerOfTwo: false,
    algorithm: 'MaxRects',
    format: 'png',
    quality: 80,
    contourBleed: true,
    paddingBleed: true,
    filterUnused: true,
    removeTextureInBundle: true,
    removeImageInBundle: true,
    removeSpriteAtlasInBundle: true,
    compressSettings: {},
    textureSetting: {
      wrapModeS: 'clamp-to-edge',
      wrapModeT: 'clamp-to-edge',
      minfilter: 'linear',
      magfilter: 'linear',
      mipfilter: 'none',
      anisotropy: 0,
    },
  };
}

function writePac(dir, ppaName, config) {
  const pacPath = join(dir, `${ppaName}.pac`);
  const metaPath = `${pacPath}.meta`;
  writeFileSync(pacPath, `${JSON.stringify({ __type__: 'cc.SpriteAtlas' }, null, 2)}\n`, 'utf8');
  let uuid = makeUuid(`slot53:auto-atlas:${ppaName}`);
  if (existsSync(metaPath)) {
    const existing = readJson(metaPath);
    if (existing.uuid) {
      uuid = existing.uuid;
    }
  }
  writeJson(metaPath, {
    ver: '1.0.8',
    importer: 'auto-atlas',
    imported: true,
    uuid,
    files: ['.json'],
    subMetas: {},
    userData: config,
  });
  return { pacPath, uuid };
}

function updatePngPackable(dir, excludeNames) {
  const packed = [];
  const excluded = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.png.meta')) {
      continue;
    }
    const name = file.replace(/\.png\.meta$/, '');
    const metaPath = join(dir, file);
    const meta = readJson(metaPath);
    const sfKey = Object.keys(meta.subMetas || {}).find((key) => meta.subMetas[key].importer === 'sprite-frame');
    if (!sfKey) {
      continue;
    }
    const userData = meta.subMetas[sfKey].userData;
    const isExcluded = excludeNames.has(name);
    userData.packable = !isExcluded;
    writeJson(metaPath, meta);
    if (isExcluded) {
      excluded.push(name);
    } else {
      packed.push(name);
    }
  }
  return { packed, excluded };
}

// 符號圖示關閉 trim：PNG 為 256×256 透明底正方形，SpriteFrame 保留完整 raw 尺寸，
// 避免 trim 後非正方形尺寸被 Icon 150×150 固定節點拉伸成橢圓。
function disableSpriteTrim(dir) {
  const updated = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.png.meta')) {
      continue;
    }
    const metaPath = join(dir, file);
    const meta = readJson(metaPath);
    const sfKey = Object.keys(meta.subMetas || {}).find((key) => meta.subMetas[key].importer === 'sprite-frame');
    if (!sfKey) {
      continue;
    }
    const userData = meta.subMetas[sfKey].userData;
    const rawW = userData.rawWidth;
    const rawH = userData.rawHeight;
    if (!rawW || !rawH) {
      continue;
    }
    const halfW = rawW / 2;
    const halfH = rawH / 2;
    userData.trimType = 'none';
    userData.trimX = 0;
    userData.trimY = 0;
    userData.width = rawW;
    userData.height = rawH;
    userData.offsetX = 0;
    userData.offsetY = 0;
    userData.vertices = {
      rawPosition: [-halfW, -halfH, 0, halfW, -halfH, 0, -halfW, halfH, 0, halfW, halfH, 0],
      indexes: [0, 1, 2, 2, 1, 3],
      uv: [0, rawH, rawW, rawH, 0, 0, rawW, 0],
      nuv: [0, 0, 1, 0, 0, 1, 1, 1],
      minPos: [-halfW, -halfH, 0],
      maxPos: [halfW, halfH, 0],
    };
    writeJson(metaPath, meta);
    updated.push(file.replace(/\.png\.meta$/, ''));
  }
  return updated;
}

const symbolsDir = join(TEX_ROOT, 'symbols');
const uiDir = join(TEX_ROOT, 'ui');

// 單一 .pac 放在 textures/slot53/ 根目錄：Auto Atlas 會遞迴收納子資料夾（symbols/、ui/）的 SpriteFrame，
// 讓 11 張符號與 34 張 UI 圖合成同一頁（建置實測 1 頁），避免符號／UI 之間的跨頁切批。
const allPac = writePac(TEX_ROOT, 'slot53-all', buildAtlasConfig(2048, 2048));

const symbolResult = updatePngPackable(symbolsDir, new Set());
const uiResult = updatePngPackable(uiDir, new Set(['bg_stars', 'fg_vignette']));
const trimDisabled = disableSpriteTrim(symbolsDir);

console.log('Auto Atlas 設定已寫入：');
console.log(`- symbols: ${symbolResult.packed.length} frames；ui: ${uiResult.packed.length} frames -> ${allPac.pacPath.slice(ROOT.length + 1)} (max 2048x2048, padding 2, MaxRects, no rotation) uuid=${allPac.uuid}`);
console.log(`- symbols trim disabled (trimType=none, full raw rect): ${trimDisabled.length} frames`);
console.log(`- excluded (packable=false): ${uiResult.excluded.join(', ') || '(none)'}`);
