// 產生 Cocos Creator 3.8.8 的 prefab / scene 序列化檔，並同步 PNG .meta 的 9-slice border
// 序列化格式對照：現有 Slot53.scene、本專案 .meta 與 Cocos 引擎 3.8 編輯器內建範本
//   （cc.PrefabInfo / cc.CompPrefabInfo / UI 元件欄位 / 自訂腳本壓縮 UUID __type__）
// 執行：node tools/build-slot53-assets.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const PREFAB_DIR = join(ASSETS, 'prefabs', 'slot53');
const SCENE_PATH = join(ASSETS, 'scenes', 'Slot53.scene');
const UI_LAYER = 33554432; // 1 << 25 (UI_2D)
const DEFAULT_LAYER = 1073741824; // 1 << 30
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// 文字清晰化：只在此處對邏輯值加倍一次（節點縮放 0.5，字級/行高/尺寸 ×2）
const CLARITY_NODE_SCALE = 0.5;
const CLARITY_MULTIPLIER = 2;
const MAX_LOGICAL_FONT_SIZE = 45; // 最大邏輯字級（報獎次數數字 45＝內文 15 的 3 倍），輸出上限 90
const MAX_LOGICAL_LINE_HEIGHT = 52; // 最大邏輯行高（報獎次數數字 52），輸出上限 104

// CHAR 字元圖集最佳化：統一邏輯字級（13 / 15 / 16 / 20 / 24 / 30 / 45）與文字色票，
// 相近字級與相近金色合併，降低 (字元, 字級, 字型, 顏色) 快取項目數；視覺階層與設計意圖不變。
const LABEL_TYPE_SCALE = Object.freeze([13, 15, 16, 20, 24, 30, 45]);
const LABEL_TEXT_COLORS = Object.freeze(['#F4F7FF', '#9FB2DB', '#6F82AD', '#DEB969', '#1F1500']);

function toClaritySize(logicalValue, maxLogical, fieldName) {
  if (!Number.isFinite(logicalValue) || logicalValue <= 0 || logicalValue > maxLogical) {
    throw new Error(`${fieldName} 邏輯值 ${logicalValue} 超出上限 ${maxLogical}`);
  }
  return logicalValue * CLARITY_MULTIPLIER;
}
const PREFABS = ['Symbol', 'TopBar', 'ControlBar', 'FreeGamePanel', 'HelpOverlay'];

// ── 基本工具 ──────────────────────────────────────────────
function sha(seed) {
  return createHash('sha256').update(seed).digest();
}

function shortId(seed) {
  return sha(seed).subarray(0, 16).toString('base64').replace(/=+$/, '');
}

function makeUuid(seed) {
  const h = sha(seed).toString('hex').slice(0, 32).split('');
  h[12] = '4';
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

/** 對應 Cocos Creator 的壓縮 UUID（自訂腳本元件 __type__）：前 5 個 hex + 其餘 27 hex 每 3 位轉 2 個 base64 */
function compressUuid(uuid) {
  const hex = uuid.replace(/-/g, '');
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) {
    const n = parseInt(hex.slice(i, i + 3), 16);
    out += BASE64[(n >> 6) & 63] + BASE64[n & 63];
  }
  return out;
}

// 對照 Cocos 引擎內建 prefab 的已知範例，確保壓縮方式正確
if (compressUuid('b2bd1fa7-8d7c-49c5-a158-df29a6d3a594') !== 'b2bd1+njXxJxaFY3ymm06WU') {
  throw new Error('compressUuid 驗證失敗');
}

function parseHexColor(hex) {
  const h = hex.replace('#', '');
  return {
    __type__: 'cc.Color',
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255,
  };
}

const vec3 = (x, y, z = 0) => ({ __type__: 'cc.Vec3', x, y, z });
const vec2 = (x, y) => ({ __type__: 'cc.Vec2', x, y });
const quat = () => ({ __type__: 'cc.Quat', x: 0, y: 0, z: 0, w: 1 });
const ref = (id) => ({ __id__: id });
const color = (hex) => parseHexColor(hex);

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function ensureMeta(metaPath, buildMeta) {
  if (existsSync(metaPath)) {
    const existing = readJson(metaPath);
    if (existing.uuid) {
      return existing.uuid;
    }
  }
  const meta = buildMeta();
  writeJson(metaPath, meta);
  return meta.uuid;
}

// ── 圖片 meta 索引與 9-slice border 更新 ──────────────────
const IMAGE_META = {};
for (const sub of ['symbols', 'ui']) {
  const dir = join(ASSETS, 'textures', 'slot53', sub);
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.png.meta')) {
      continue;
    }
    const metaPath = join(dir, file);
    const meta = readJson(metaPath);
    const sfKey = Object.keys(meta.subMetas).find((key) => meta.subMetas[key].importer === 'sprite-frame');
    if (!sfKey) {
      throw new Error(`PNG meta 缺少 sprite-frame: ${metaPath}`);
    }
    const name = file.replace(/\.png\.meta$/, '');
    IMAGE_META[name] = {
      metaPath,
      meta,
      sfKey,
      spriteFrameUuid: meta.subMetas[sfKey].uuid,
    };
  }
}

const NINE_SLICE_BORDERS = {
  panel_panel: 28,
  panel_alt: 28,
  panel_frame: 44,
  panel_overlay: 32,
  button_normal: 24,
  button_pressed: 24,
  button_disabled: 24,
  button_primary_normal: 28,
  button_primary_pressed: 28,
  button_primary_disabled: 28,
  progress_bar_bg: 8,
  progress_fill: 8,
  fg_card_bg: 32,
  fg_card_border: 32,
  fg_capsule: 20,
};

for (const [name, border] of Object.entries(NINE_SLICE_BORDERS)) {
  const entry = IMAGE_META[name];
  if (!entry) {
    throw new Error(`缺少圖片 meta: ${name}`);
  }
  const userData = entry.meta.subMetas[entry.sfKey].userData;
  userData.borderTop = border;
  userData.borderBottom = border;
  userData.borderLeft = border;
  userData.borderRight = border;
  if (entry.meta.userData.type !== 'sprite-frame') {
    entry.meta.userData.type = 'sprite-frame';
  }
  writeJson(entry.metaPath, entry.meta);
}
for (const name of Object.keys(IMAGE_META)) {
  if (IMAGE_META[name].meta.userData.type !== 'sprite-frame') {
    throw new Error(`圖片 meta type 不是 sprite-frame: ${name} (${IMAGE_META[name].meta.userData.type})`);
  }
}

function spriteFrameRef(name) {
  const entry = IMAGE_META[name];
  if (!entry) {
    throw new Error(`找不到圖片 meta: ${name}`);
  }
  return { __uuid__: entry.spriteFrameUuid, __expectedType__: 'cc.SpriteFrame' };
}

// ── 腳本 meta（壓縮 UUID 作為自訂元件 __type__）──────────
const SCRIPT_NAMES = [
  'SymbolView',
  'SymbolLibrary',
  'ReelView',
  'TopBar',
  'ControlBar',
  'FreeGamePanel',
  'HelpOverlay',
  'FreeGameIntro',
  'FreeGameEnd',
  'Slot53App',
];
const SCRIPT_TYPES = {};
for (const name of SCRIPT_NAMES) {
  const metaPath = join(ASSETS, 'scripts', 'slot53', `${name}.ts.meta`);
  if (!existsSync(metaPath)) {
    throw new Error(`缺少腳本 meta: ${metaPath}`);
  }
  const meta = readJson(metaPath);
  SCRIPT_TYPES[name] = compressUuid(meta.uuid);
}

// 字型 meta（Noto Sans TC Regular / Bold 子集 TTF；由 tools/build-fonts.mjs 產生）
const FONT_UUIDS = {};
for (const style of ['Regular', 'Bold']) {
  const metaPath = join(ASSETS, 'fonts', `NotoSansTC-${style}.ttf.meta`);
  if (!existsSync(metaPath)) {
    throw new Error(`缺少字型 meta: ${metaPath}（請先執行 node tools/build-fonts.mjs）`);
  }
  FONT_UUIDS[style] = readJson(metaPath).uuid;
}
const fontRef = (style) => ({ __uuid__: FONT_UUIDS[style], __expectedType__: 'cc.TTFFont' });

// ── 目錄 / prefab / scene meta（沿用既有 UUID）─────────────
mkdirSync(PREFAB_DIR, { recursive: true });

function ensureDirMeta(dirPath, seed) {
  return ensureMeta(`${dirPath}.meta`, () => ({
    ver: '1.2.0',
    importer: 'directory',
    imported: true,
    uuid: makeUuid(seed),
    files: [],
    subMetas: {},
    userData: {},
  }));
}

ensureDirMeta(join(ASSETS, 'prefabs'), 'slot53:dir:prefabs');
ensureDirMeta(PREFAB_DIR, 'slot53:dir:prefabs:slot53');
// 既有 assets/scenes 與 Slot53.scene.meta 保留原 UUID
if (!existsSync(join(ASSETS, 'scenes.meta'))) {
  ensureDirMeta(join(ASSETS, 'scenes'), 'slot53:dir:scenes');
}
if (!existsSync(`${SCENE_PATH}.meta`)) {
  writeJson(`${SCENE_PATH}.meta`, {
    ver: '1.1.50',
    importer: 'scene',
    imported: true,
    uuid: makeUuid('slot53:scene:Slot53'),
    files: ['.json'],
    subMetas: {},
    userData: {},
  });
}
const SCENE_META = readJson(`${SCENE_PATH}.meta`);

const PREFAB_UUIDS = {};
for (const name of PREFABS) {
  const metaPath = join(PREFAB_DIR, `${name}.prefab.meta`);
  PREFAB_UUIDS[name] = ensureMeta(metaPath, () => ({
    ver: '1.1.50',
    importer: 'prefab',
    imported: true,
    uuid: makeUuid(`slot53:prefab:${name}`),
    files: ['.json'],
    subMetas: {},
    userData: {
      syncNodeName: name,
    },
  }));
}

// ── 序列化文件建構器 ──────────────────────────────────────
class DocBuilder {
  constructor(name, isPrefab) {
    this.name = name;
    this.isPrefab = isPrefab;
    this.doc = [];
    this.seq = 0;
  }

  nextId(tag = 'id') {
    return shortId(`${this.name}:${tag}:${this.seq++}`);
  }

  alloc(obj) {
    this.doc.push(obj);
    return this.doc.length - 1;
  }

  createNode(parentId, options) {
    const nodeId = this.alloc({});
    const node = {
      __type__: 'cc.Node',
      _name: options.name,
      _objFlags: 0,
      _parent: parentId === null ? null : ref(parentId),
      _children: [],
      _active: options.active !== false,
      _components: [],
      _prefab: null,
      _lpos: vec3(options.x ?? 0, options.y ?? 0, 0),
      _lrot: quat(),
      _lscale: vec3(options.scale ?? 1, options.scale ?? 1, 1),
      _mobility: 0,
      _layer: options.layer ?? UI_LAYER,
      _euler: vec3(0, 0, 0),
      _id: this.isPrefab ? '' : this.nextId('node'),
    };
    this.doc[nodeId] = node;
    if (parentId !== null) {
      this.doc[parentId]._children.push(ref(nodeId));
    }
    if (options.ui !== false) {
      this.addComponent(nodeId, 'cc.UITransform', {
        _contentSize: { __type__: 'cc.Size', width: options.w ?? 100, height: options.h ?? 100 },
        _anchorPoint: vec2(options.ax ?? 0.5, options.ay ?? 0.5),
      });
    }
    if (this.isPrefab) {
      const prefabInfoId = this.alloc({
        __type__: 'cc.PrefabInfo',
        root: ref(1),
        asset: ref(0),
        fileId: this.nextId('nodePrefabInfo'),
        instance: null,
        targetOverrides: null,
        nestedPrefabInstanceRoots: null,
      });
      node._prefab = ref(prefabInfoId);
    }
    return nodeId;
  }

  addComponent(nodeId, type, fields) {
    const comp = {
      __type__: type,
      _name: '',
      _objFlags: 0,
      node: ref(nodeId),
      _enabled: true,
      __prefab: null,
      ...fields,
      _id: this.isPrefab ? '' : this.nextId('comp'),
    };
    const compId = this.alloc(comp);
    this.doc[nodeId]._components.push(ref(compId));
    if (this.isPrefab) {
      const infoId = this.alloc({
        __type__: 'cc.CompPrefabInfo',
        fileId: this.nextId('compPrefabInfo'),
      });
      comp.__prefab = ref(infoId);
    }
    return compId;
  }
}

function createLabelNode(b, parentId, spec) {
  // 文字清晰化：節點 scale 0.5，fontSize / lineHeight / UITransform 尺寸加倍，位置不變
  // 傳入的 spec.fontSize / spec.lineHeight / spec.w / spec.h 一律是邏輯值；只在此函式加倍一次
  const clearFontSize = toClaritySize(spec.fontSize, MAX_LOGICAL_FONT_SIZE, `${spec.name} fontSize`);
  const logicalLineHeight = spec.lineHeight ?? spec.fontSize;
  const clearLineHeight = toClaritySize(logicalLineHeight, MAX_LOGICAL_LINE_HEIGHT, `${spec.name} lineHeight`);
  // 字級與文字顏色必須落在統一表內（避免新增快取組合）
  if (!LABEL_TYPE_SCALE.includes(spec.fontSize)) {
    throw new Error(`${spec.name} fontSize ${spec.fontSize} 不在統一邏輯字級 ${LABEL_TYPE_SCALE.join('/')}`);
  }
  const specColor = (spec.color ?? '#F4F7FF').toUpperCase();
  if (!LABEL_TEXT_COLORS.includes(specColor)) {
    throw new Error(`${spec.name} 顏色 ${specColor} 不在統一文字色票 ${LABEL_TEXT_COLORS.join('/')}`);
  }
  const nodeId = b.createNode(parentId, {
    name: spec.name,
    x: spec.x ?? 0,
    y: spec.y ?? 0,
    w: spec.w * CLARITY_MULTIPLIER,
    h: spec.h * CLARITY_MULTIPLIER,
    scale: CLARITY_NODE_SCALE,
    active: spec.active,
  });
  const labelFields = {
    _visFlags: 0,
    _customMaterial: null,
    _srcBlendFactor: 2,
    _dstBlendFactor: 4,
    _color: color(spec.color ?? '#F4F7FF'),
    _string: spec.text,
    _horizontalAlign: { left: 0, center: 1, right: 2 }[spec.align ?? 'center'],
    _verticalAlign: { top: 0, center: 1, bottom: 2 }[spec.valign ?? 'center'],
    _actualFontSize: clearFontSize,
    _fontSize: clearFontSize,
    _fontFamily: 'NotoSansTC',
    _lineHeight: clearLineHeight,
    _overflow: spec.overflow ?? 2,
    _enableWrapText: spec.wrap ?? false,
    _font: fontRef(spec.bold ? 'Bold' : 'Regular'),
    _isSystemFontUsed: false,
    _isItalic: false,
    _isBold: false,
    _isUnderline: false,
    _underlineHeight: 2,
    _cacheMode: 2, // Label.CacheMode.CHAR（引擎 cc.d.ts：NONE=0, BITMAP=1, CHAR=2）
  };
  if (spec.outline) {
    labelFields._enableOutline = true;
    labelFields._outlineColor = color(spec.outlineColor ?? '#050818');
    labelFields._outlineWidth = spec.outlineWidth ?? 4;
  }
  const compId = b.addComponent(nodeId, 'cc.Label', labelFields);
  b.addComponent(nodeId, 'cc.Sorting2D', {
    _sortingLayer: 0,
    _sortingOrder: spec.sortingOrder ?? 300,
  });
  return { nodeId, compId };
}

function createSpriteNode(b, parentId, spec) {
  const nodeId = b.createNode(parentId, {
    name: spec.name,
    x: spec.x ?? 0,
    y: spec.y ?? 0,
    w: spec.w,
    h: spec.h,
    ax: spec.ax,
    ay: spec.ay,
    active: spec.active,
  });
  const compId = b.addComponent(nodeId, 'cc.Sprite', {
    _visFlags: 0,
    _customMaterial: null,
    _srcBlendFactor: 2,
    _dstBlendFactor: 4,
    _color: color('#FFFFFF'),
    _spriteFrame: spec.frame ? spriteFrameRef(spec.frame) : null,
    _type: spec.sliced ? 1 : 0,
    _fillType: 0,
    _sizeMode: 0,
    _fillCenter: vec2(0, 0),
    _fillStart: 0,
    _fillRange: 0,
    _isTrimmedMode: spec.trimmed !== false,
    _useGrayscale: false,
    _atlas: null,
  });
  if (spec.addSorting !== false) {
    b.addComponent(nodeId, 'cc.Sorting2D', {
      _sortingLayer: 0,
      _sortingOrder: spec.sortingOrder ?? 100,
    });
  }
  return { nodeId, compId };
}

function createButtonNode(b, parentId, spec) {
  const prefix = spec.primary ? 'button_primary_' : 'button_';
  const normal = `${prefix}normal`;
  const pressed = `${prefix}pressed`;
  const disabled = `${prefix}disabled`;
  const sprite = createSpriteNode(b, parentId, {
    name: spec.name,
    x: spec.x,
    y: spec.y,
    w: spec.w,
    h: spec.h,
    frame: normal,
    sliced: true,
    addSorting: false,
  });
  const buttonId = b.addComponent(sprite.nodeId, 'cc.Button', {
    clickEvents: [],
    _interactable: true,
    _transition: 2,
    _normalColor: color('#FFFFFF'),
    _hoverColor: color('#FFFFFF'),
    _pressedColor: color('#FFFFFF'),
    _disabledColor: color('#FFFFFF'),
    _normalSprite: spriteFrameRef(normal),
    _hoverSprite: spriteFrameRef(normal),
    _pressedSprite: spriteFrameRef(pressed),
    _disabledSprite: spriteFrameRef(disabled),
    _duration: 0.1,
    _zoomScale: 1.2,
    _target: ref(sprite.nodeId),
  });
  b.addComponent(sprite.nodeId, 'cc.Sorting2D', {
    _sortingLayer: 0,
    _sortingOrder: spec.sortingOrder ?? 100,
  });
  const label = createLabelNode(b, sprite.nodeId, {
    name: 'Label',
    x: 0,
    y: 0,
    w: spec.labelW,
    h: spec.labelH,
    text: spec.text,
    fontSize: spec.fontSize,
    lineHeight: spec.lineHeight,
    color: spec.textColor ?? '#F4F7FF',
    align: 'center',
    valign: 'center',
    bold: true,
    sortingOrder: spec.labelSortingOrder ?? 300,
  });
  return {
    nodeId: sprite.nodeId,
    spriteId: sprite.compId,
    buttonId,
    labelNodeId: label.nodeId,
    labelCompId: label.compId,
  };
}

// ── 各 prefab 內容 ───────────────────────────────────────
function buildSymbolContent(b, rootId) {
  const icon = createSpriteNode(b, rootId, {
    name: 'Icon',
    x: 0,
    y: 0,
    w: 150,
    h: 150,
    frame: 'symbol_planet',
    sliced: false,
    trimmed: false, // 使用完整 raw 256×256 正方形，不套用 trim rect
    sortingOrder: 200,
  });
  // 一般符號維持無文字；只有 MONEY 金額與 WILD／SCATTER 文字標籤（不建 NameLabel、不建高亮框）
  // 版面由 SymbolView 動態調整（圖示 0.78 倍上移），標籤留在圖示下方格子內
  const amountLabel = createLabelNode(b, rootId, {
    name: 'AmountLabel',
    x: 0,
    y: -52,
    w: 120,
    h: 34,
    text: '0',
    fontSize: 30,
    lineHeight: 34,
    color: '#DEB969',
    align: 'center',
    valign: 'center',
    overflow: 2,
    bold: true,
    outline: true,
    outlineColor: '#050818',
    outlineWidth: 4,
    sortingOrder: 300,
  });
  // WILD／SCATTER 專用文字標籤（Bold 字型＋深色描邊；由 SymbolView 依符號開關，其他符號維持無文字）
  const specialLabel = createLabelNode(b, rootId, {
    name: 'SpecialLabel',
    x: 0,
    y: -52,
    w: 120,
    h: 22,
    // 15 級 Bold＋深色描邊；預設文字 WILD，實際由 SymbolView 依 cell.symbol 設定
    text: 'WILD',
    fontSize: 15,
    lineHeight: 20,
    color: '#F4F7FF',
    align: 'center',
    valign: 'center',
    overflow: 2,
    bold: true,
    outline: true,
    outlineColor: '#050818',
    outlineWidth: 4,
    sortingOrder: 300,
  });
  b.addComponent(rootId, SCRIPT_TYPES.SymbolView, {
    icon: ref(icon.compId),
    amountLabel: ref(amountLabel.compId),
    specialLabel: ref(specialLabel.compId),
    rewardGlowFrame: spriteFrameRef('fx_particle_cyan'),
  });
}

function createStatCard(b, parentId, name, title, value, x) {
  const card = createSpriteNode(b, parentId, {
    name,
    x,
    y: 0,
    w: 280,
    h: 58,
    frame: 'panel_alt',
    sliced: true,
    sortingOrder: 100,
  });
  createLabelNode(b, card.nodeId, {
    name: 'Name',
    x: -80,
    y: 0,
    w: 100,
    h: 24,
    text: title,
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'left',
    sortingOrder: 300,
  });
  const val = createLabelNode(b, card.nodeId, {
    name: 'Value',
    x: 48,
    y: 0,
    w: 160,
    h: 36,
    text: value,
    fontSize: 30,
    lineHeight: 34,
    color: '#F4F7FF',
    align: 'right',
    bold: true,
    sortingOrder: 300,
  });
  return val.compId;
}

function buildTopBarContent(b, rootId) {
  const topBarHeight = 76;
  createSpriteNode(b, rootId, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 1256,
    h: topBarHeight,
    frame: 'panel_panel',
    sliced: true,
    sortingOrder: 100,
  });
  // 標題組（Title + 間距 + TitleEn）依 TopBar 高度垂直置中，上下留白相等，不單獨調任一 Label
  const titleHeight = 40;
  const titleEnHeight = 18;
  const titleGap = 2;
  const titleGroupHeight = titleHeight + titleGap + titleEnHeight;
  const titleTopMargin = (topBarHeight - titleGroupHeight) / 2;
  const titleTop = topBarHeight / 2 - titleTopMargin;
  const titleY = titleTop - titleHeight / 2;
  const titleEnY = titleTop - titleHeight - titleGap - titleEnHeight / 2;
  createLabelNode(b, rootId, {
    name: 'Title',
    x: -500,
    y: titleY,
    w: 230,
    h: titleHeight,
    text: '星礦工坊',
    fontSize: 30,
    lineHeight: 38,
    color: '#F4F7FF',
    bold: true,
    sortingOrder: 300,
  });
  createLabelNode(b, rootId, {
    name: 'TitleEn',
    x: -500,
    y: titleEnY,
    w: 230,
    h: titleEnHeight,
    text: 'Star Ore Workshop',
    fontSize: 15,
    lineHeight: 16,
    color: '#9FB2DB',
    sortingOrder: 300,
  });
  const balanceLabel = createStatCard(b, rootId, 'BalanceCard', '餘額', '100,000', -215);
  const betLabel = createStatCard(b, rootId, 'BetCard', '下注', '50', 85);
  const winLabel = createStatCard(b, rootId, 'WinCard', '贏分', '0', 385);
  return b.addComponent(rootId, SCRIPT_TYPES.TopBar, {
    balanceLabel: ref(balanceLabel),
    betLabel: ref(betLabel),
    winLabel: ref(winLabel),
  });
}

function buildControlBarContent(b, rootId) {
  createSpriteNode(b, rootId, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 1256,
    h: 104,
    frame: 'panel_panel',
    sliced: true,
    sortingOrder: 100,
  });

  // 下注區三件組對稱：－鈕／下注框／＋鈕彼此間距 12px，－／＋同為 64×64
  const betMinus = createButtonNode(b, rootId, {
    name: 'BetMinus',
    x: -467,
    y: 0,
    w: 64,
    h: 64,
    text: '-',
    fontSize: 30,
    lineHeight: 34,
    labelW: 52,
    labelH: 52,
  });

  const pill = createSpriteNode(b, rootId, {
    name: 'BetPill',
    x: -364,
    y: 0,
    w: 118,
    h: 64,
    frame: 'panel_alt',
    sliced: true,
    sortingOrder: 100,
  });
  createLabelNode(b, pill.nodeId, {
    name: 'Caption',
    x: 0,
    y: 16,
    w: 100,
    h: 16,
    text: '下注',
    fontSize: 15,
    lineHeight: 16,
    color: '#9FB2DB',
    sortingOrder: 300,
  });
  const betValueLabel = createLabelNode(b, pill.nodeId, {
    name: 'Value',
    x: 0,
    y: -8,
    w: 106,
    h: 28,
    text: '50',
    fontSize: 24,
    lineHeight: 28,
    color: '#F4F7FF',
    bold: true,
    sortingOrder: 300,
  });

  const betPlus = createButtonNode(b, rootId, {
    name: 'BetPlus',
    x: -261,
    y: 0,
    w: 64,
    h: 64,
    text: '+',
    fontSize: 30,
    lineHeight: 34,
    labelW: 52,
    labelH: 52,
  });

  const startButton = createButtonNode(b, rootId, {
    name: 'StartButton',
    x: -122,
    y: 0,
    w: 190,
    h: 66,
    text: '開始',
    fontSize: 30,
    lineHeight: 34,
    textColor: '#1F1500',
    labelW: 170,
    labelH: 56,
    primary: true,
  });

  const autoButton = createButtonNode(b, rootId, {
    name: 'AutoButton',
    x: 47,
    y: 0,
    w: 100,
    h: 64,
    text: '自動',
    fontSize: 24,
    lineHeight: 26,
    labelW: 88,
    labelH: 52,
  });

  const speedButton = createButtonNode(b, rootId, {
    name: 'SpeedButton',
    x: 174,
    y: 0,
    w: 126,
    h: 64,
    text: '加速：一般',
    fontSize: 20,
    lineHeight: 24,
    textColor: '#9FB2DB',
    labelW: 114,
    labelH: 52,
  });

  const soundButton = createButtonNode(b, rootId, {
    name: 'SoundButton',
    x: 314,
    y: 0,
    w: 126,
    h: 64,
    text: '音效：開',
    fontSize: 20,
    lineHeight: 24,
    textColor: '#9FB2DB',
    labelW: 114,
    labelH: 52,
  });

  const helpButton = createButtonNode(b, rootId, {
    name: 'HelpButton',
    x: 439,
    y: 0,
    w: 96,
    h: 64,
    text: '說明',
    fontSize: 24,
    lineHeight: 26,
    labelW: 84,
    labelH: 52,
  });

  return b.addComponent(rootId, SCRIPT_TYPES.ControlBar, {
    betMinusButton: ref(betMinus.buttonId),
    betPlusButton: ref(betPlus.buttonId),
    startButton: ref(startButton.buttonId),
    autoButton: ref(autoButton.buttonId),
    speedButton: ref(speedButton.buttonId),
    soundButton: ref(soundButton.buttonId),
    helpButton: ref(helpButton.buttonId),
    betValueLabel: ref(betValueLabel.compId),
    speedLabel: ref(speedButton.labelCompId),
    soundLabel: ref(soundButton.labelCompId),
    startLabel: ref(startButton.labelCompId),
    autoLabel: ref(autoButton.labelCompId),
  });
}

function buildFreeGamePanelContent(b, rootId) {
  createSpriteNode(b, rootId, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 260,
    h: 244,
    frame: 'panel_alt',
    sliced: true,
    sortingOrder: 100,
  });
  createLabelNode(b, rootId, {
    name: 'Title',
    x: 0,
    y: 96,
    w: 224,
    h: 28,
    text: '免費遊戲',
    fontSize: 20,
    lineHeight: 26,
    color: '#DEB969',
    align: 'left',
    bold: true,
    sortingOrder: 300,
  });

  const rows = [
    ['RemainingName', '剩餘次數', 'RemainingValue', '0', 56],
    ['MultiplierName', '倍率', 'MultiplierValue', '×1', 22],
    ['TotalWinName', '累積贏分', 'TotalWinValue', '0', -12],
  ];
  const valueIds = {};
  for (const [nameNodeName, nameText, valueNodeName, valueText, y] of rows) {
    createLabelNode(b, rootId, {
      name: nameNodeName,
      x: -56,
      y,
      w: 120,
      h: 24,
      text: nameText,
      fontSize: 15,
      lineHeight: 20,
      color: '#9FB2DB',
      align: 'left',
      sortingOrder: 300,
    });
    const label = createLabelNode(b, rootId, {
      name: valueNodeName,
      x: 70,
      y,
      w: 90,
      h: 26,
      text: valueText,
      fontSize: 20,
      lineHeight: 24,
      color: '#F4F7FF',
      align: 'right',
      bold: true,
      sortingOrder: 300,
    });
    valueIds[valueNodeName] = label.compId;
  }

  const progressLabel = createLabelNode(b, rootId, {
    name: 'ProgressLabel',
    x: 0,
    y: -46,
    w: 224,
    h: 20,
    text: '收集進度 0 / 6',
    fontSize: 15,
    lineHeight: 18,
    color: '#9FB2DB',
    align: 'left',
    sortingOrder: 300,
  });

  const bar = createSpriteNode(b, rootId, {
    name: 'ProgressBar',
    x: 0,
    y: -70,
    w: 196,
    h: 16,
    frame: 'progress_bar_bg',
    sliced: true,
    sortingOrder: 130,
  });
  const fill = createSpriteNode(b, bar.nodeId, {
    name: 'ProgressFill',
    x: -98,
    y: 0,
    w: 196,
    h: 16,
    ax: 0,
    ay: 0.5,
    frame: 'progress_fill',
    sliced: true,
    active: false,
    sortingOrder: 131,
  });

  createLabelNode(b, rootId, {
    name: 'Note',
    x: 0,
    y: -100,
    w: 224,
    h: 36,
    text: '每收集 1 個星幣進度 +1，滿 6 升倍率（上限 ×10）',
    fontSize: 13,
    lineHeight: 17,
    color: '#6F82AD',
    align: 'left',
    wrap: true,
    sortingOrder: 300,
  });

  return b.addComponent(rootId, SCRIPT_TYPES.FreeGamePanel, {
    remainingLabel: ref(valueIds.RemainingValue),
    multiplierLabel: ref(valueIds.MultiplierValue),
    totalWinLabel: ref(valueIds.TotalWinValue),
    progressLabel: ref(progressLabel.compId),
    progressFill: ref(fill.nodeId),
  });
}

function buildHelpOverlayContent(b, rootId) {
  const mask = createSpriteNode(b, rootId, {
    name: 'Mask',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    frame: 'mask',
    sliced: false,
    sortingOrder: 400,
  });
  const panel = createSpriteNode(b, rootId, {
    name: 'Panel',
    x: 0,
    y: 0,
    w: 1120,
    h: 640,
    frame: 'panel_overlay',
    sliced: true,
    sortingOrder: 410,
  });
  createLabelNode(b, panel.nodeId, {
    name: 'Title',
    x: 0,
    y: 288,
    w: 400,
    h: 38,
    text: '玩法說明',
    fontSize: 30,
    lineHeight: 34,
    color: '#F4F7FF',
    bold: true,
    sortingOrder: 420,
  });
  const lineContent = b.createNode(panel.nodeId, { name: 'LineContent', x: -405, y: 85, w: 290, h: 360 });
  // 中欄加高容納兩段 4 行說明；右欄下移至與其他欄標題同高並加高，讓所有文字留在面板內
  const paytableContent = b.createNode(panel.nodeId, { name: 'PaytableContent', x: -80, y: 55, w: 300, h: 500 });
  const rulesContent = b.createNode(panel.nodeId, { name: 'RulesContent', x: 322, y: 0, w: 440, h: 550 });
  const closeButton = createButtonNode(b, panel.nodeId, {
    name: 'CloseButton',
    x: 486,
    y: -284,
    w: 110,
    h: 42,
    text: '關閉',
    fontSize: 20,
    lineHeight: 24,
    labelW: 100,
    labelH: 32,
    sortingOrder: 415,
    labelSortingOrder: 425,
  });

  b.addComponent(rootId, 'cc.BlockInputEvents', {});
  return b.addComponent(rootId, SCRIPT_TYPES.HelpOverlay, {
    mask: ref(mask.nodeId),
    closeButton: ref(closeButton.buttonId),
    lineContentRoot: ref(lineContent),
    paytableContentRoot: ref(paytableContent),
    rulesContentRoot: ref(rulesContent),
    regularFont: fontRef('Regular'),
    boldFont: fontRef('Bold'),
  });
}

// 免費遊戲報獎畫面（宣告卡／暗角／星盤／星軌容器／掃光／星塵／金點／再觸發橫幅）
// 靜態版面以盤面框中央 (-142, 17) 為基準；執行時 FreeGameIntro 由 reelView 節點動態換算對齊。
function buildFreeGameIntroContent(b, rootId, bx, by) {
  createSpriteNode(b, rootId, {
    name: 'Dim',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    frame: 'fg_vignette',
    sliced: false,
    sortingOrder: 450,
  });
  b.createNode(rootId, { name: 'Trails', x: bx, y: by, w: 782, h: 466 });
  createSpriteNode(b, rootId, {
    name: 'StarDisc',
    x: bx,
    y: by,
    w: 420,
    h: 420,
    frame: 'fg_star_disc',
    sliced: false,
    sortingOrder: 480,
  });

  // 宣告卡 560×380（內區扣金邊與飾角後 ±240×±150）；9-slice border 32 不變形
  const card = b.createNode(rootId, { name: 'Card', x: bx, y: by, w: 560, h: 380 });
  createSpriteNode(b, card, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 560,
    h: 380,
    frame: 'fg_card_bg',
    sliced: true,
    sortingOrder: 490,
  });
  createSpriteNode(b, card, {
    name: 'Border',
    x: 0,
    y: 0,
    w: 560,
    h: 380,
    frame: 'fg_card_border',
    sliced: true,
    sortingOrder: 491,
  });
  const corners = [
    ['CornerTL', -262, 172],
    ['CornerTR', 262, 172],
    ['CornerBL', -262, -172],
    ['CornerBR', 262, -172],
  ];
  for (const [name, x, y] of corners) {
    createSpriteNode(b, card, {
      name,
      x,
      y,
      w: 36,
      h: 36,
      frame: 'fg_corner',
      sliced: false,
      sortingOrder: 491,
    });
  }
  for (const [name, x] of [
    ['LeftLine', -340],
    ['RightLine', 340],
  ]) {
    createSpriteNode(b, card, {
      name,
      x,
      y: 0,
      w: 110,
      h: 8,
      frame: 'fg_gold_line',
      sliced: false,
      sortingOrder: 491,
    });
  }
  // 垂直列（相對卡片中心）：FREE GAMES → 免費遊戲 → 數字 → 次免費旋轉 → 收集星幣升倍率 → 兩膠囊
  // 全部水平置中（x=0），逐列不重疊且收在扣除金邊與飾角的內區（±240×±150），下緣留白 4。
  createLabelNode(b, card, {
    name: 'Eyebrow',
    x: 0,
    y: 133,
    w: 360,
    h: 18,
    text: 'FREE GAMES',
    fontSize: 13,
    lineHeight: 16,
    color: '#9FB2DB',
    align: 'center',
    sortingOrder: 500,
  });
  createLabelNode(b, card, {
    name: 'Title',
    x: 0,
    y: 96,
    w: 360,
    h: 40,
    text: '免費遊戲',
    fontSize: 30,
    lineHeight: 36,
    color: '#DEB969',
    align: 'center',
    bold: true,
    sortingOrder: 500,
  });
  // 次數數字獨立節點在上（邏輯 45＝內文 15 的 3 倍，亮白配暖金外暈），「次免費旋轉」在下，整組對齊中軸
  const countNumber = createLabelNode(b, card, {
    name: 'CountNumber',
    x: 0,
    y: 40,
    w: 140,
    h: 56,
    text: '0',
    fontSize: 45,
    lineHeight: 52,
    color: '#F4F7FF',
    align: 'center',
    bold: true,
    outline: true,
    outlineColor: '#DEB969',
    outlineWidth: 4,
    sortingOrder: 500,
  });
  createLabelNode(b, card, {
    name: 'CountSuffix',
    x: 0,
    y: -7,
    w: 170,
    h: 22,
    text: '次免費旋轉',
    fontSize: 15,
    lineHeight: 20,
    color: '#F4F7FF',
    align: 'center',
    sortingOrder: 500,
  });
  createLabelNode(b, card, {
    name: 'RuleText',
    x: 0,
    y: -38,
    w: 440,
    h: 24,
    text: '收集星幣升倍率（上限 ×10）',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'center',
    sortingOrder: 500,
  });

  const payoutPill = b.createNode(card, { name: 'PayoutPill', x: 0, y: -80, w: 300, h: 44, active: false });
  createSpriteNode(b, payoutPill, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 300,
    h: 44,
    frame: 'fg_capsule',
    sliced: true,
    sortingOrder: 491,
  });
  const payoutLabel = createLabelNode(b, payoutPill, {
    name: 'Label',
    x: 0,
    y: 0,
    w: 270,
    h: 30,
    text: '觸發派彩 +0',
    fontSize: 20,
    lineHeight: 24,
    color: '#DEB969',
    align: 'center',
    bold: true,
    sortingOrder: 500,
  });

  const hintPill = b.createNode(card, { name: 'HintPill', x: 0, y: -128, w: 300, h: 36 });
  createSpriteNode(b, hintPill, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 300,
    h: 36,
    frame: 'fg_capsule',
    sliced: true,
    sortingOrder: 491,
  });
  createLabelNode(b, hintPill, {
    name: 'Label',
    x: 0,
    y: 0,
    w: 270,
    h: 24,
    text: '點擊畫面／空白鍵開始',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'center',
    sortingOrder: 500,
  });

  createSpriteNode(b, rootId, {
    name: 'Sweep',
    x: bx,
    y: by,
    w: 64,
    h: 320,
    frame: 'fg_sweep',
    sliced: false,
    active: false,
    sortingOrder: 515,
  });
  b.createNode(rootId, { name: 'Stardust', x: bx, y: by, w: 1, h: 1 });
  b.createNode(rootId, { name: 'GoldDots', x: bx, y: by, w: 1, h: 1 });

  const retrigger = b.createNode(rootId, { name: 'RetriggerBanner', x: bx, y: by, w: 420, h: 64, active: false });
  createSpriteNode(b, retrigger, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 420,
    h: 64,
    frame: 'fg_capsule',
    sliced: true,
    sortingOrder: 490,
  });
  const retriggerLabel = createLabelNode(b, retrigger, {
    name: 'Label',
    x: 0,
    y: 0,
    w: 380,
    h: 36,
    text: '+0 次免費旋轉',
    fontSize: 24,
    lineHeight: 30,
    color: '#DEB969',
    align: 'center',
    bold: true,
    sortingOrder: 500,
  });

  return b.addComponent(rootId, SCRIPT_TYPES.FreeGameIntro, {
    reelView: null, // 稍後由 buildScene 指派（與 Slot53App 共用）
    freeGamePanel: null,
    dimNode: ref(getChildId(b, rootId, 'Dim')),
    trailsRoot: ref(getChildId(b, rootId, 'Trails')),
    starDiscNode: ref(getChildId(b, rootId, 'StarDisc')),
    cardNode: ref(card),
    sweepNode: ref(getChildId(b, rootId, 'Sweep')),
    stardustRoot: ref(getChildId(b, rootId, 'Stardust')),
    goldDotsRoot: ref(getChildId(b, rootId, 'GoldDots')),
    payoutPill: ref(payoutPill),
    hintPill: ref(hintPill),
    retriggerBanner: ref(retrigger),
    countLabel: ref(countNumber.compId),
    payoutLabel: ref(payoutLabel.compId),
    retriggerLabel: ref(retriggerLabel.compId),
    trailFrame: spriteFrameRef('fg_star_trail'),
    stardustFrame: spriteFrameRef('fg_stardust'),
    goldDotFrame: spriteFrameRef('fg_gold_dot'),
  });
}

// 免費遊戲結束結算卡：沿用報獎卡視覺與既有 fg_* 資產（無新圖源），沿用既有排序 order 值
// 靜態位置採「統計列隱藏」版面（後端目前無 totalSpins／maxMultiplier；執行時由 layoutFreeGameEndRows 動態排列）
function buildFreeGameEndContent(b, rootId, bx, by) {
  createSpriteNode(b, rootId, {
    name: 'Dim',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    frame: 'fg_vignette',
    sliced: false,
    sortingOrder: 450,
  });
  createSpriteNode(b, rootId, {
    name: 'StarDisc',
    x: bx,
    y: by,
    w: 420,
    h: 420,
    frame: 'fg_star_disc',
    sliced: false,
    sortingOrder: 480,
  });

  const card = b.createNode(rootId, { name: 'Card', x: bx, y: by, w: 560, h: 380 });
  createSpriteNode(b, card, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 560,
    h: 380,
    frame: 'fg_card_bg',
    sliced: true,
    sortingOrder: 490,
  });
  createSpriteNode(b, card, {
    name: 'Border',
    x: 0,
    y: 0,
    w: 560,
    h: 380,
    frame: 'fg_card_border',
    sliced: true,
    sortingOrder: 491,
  });
  for (const [name, x, y] of [
    ['CornerTL', -262, 172],
    ['CornerTR', 262, 172],
    ['CornerBL', -262, -172],
    ['CornerBR', 262, -172],
  ]) {
    createSpriteNode(b, card, {
      name,
      x,
      y,
      w: 36,
      h: 36,
      frame: 'fg_corner',
      sliced: false,
      sortingOrder: 491,
    });
  }
  for (const [name, x] of [
    ['LeftLine', -340],
    ['RightLine', 340],
  ]) {
    createSpriteNode(b, card, {
      name,
      x,
      y: 0,
      w: 110,
      h: 8,
      frame: 'fg_gold_line',
      sliced: false,
      sortingOrder: 491,
    });
  }
  const eyebrow = createLabelNode(b, card, {
    name: 'Eyebrow',
    x: 0,
    y: 93,
    w: 360,
    h: 18,
    text: 'FREE GAMES COMPLETE',
    fontSize: 13,
    lineHeight: 16,
    color: '#9FB2DB',
    align: 'center',
    sortingOrder: 500,
  });
  const title = createLabelNode(b, card, {
    name: 'Title',
    x: 0,
    y: 46,
    w: 360,
    h: 40,
    text: '免費遊戲結束',
    fontSize: 30,
    lineHeight: 36,
    color: '#DEB969',
    align: 'center',
    bold: true,
    sortingOrder: 500,
  });
  const amount = createLabelNode(b, card, {
    name: 'AmountNumber',
    x: 0,
    y: -20,
    w: 440,
    h: 56,
    text: '0',
    fontSize: 45,
    lineHeight: 52,
    color: '#F4F7FF',
    align: 'center',
    bold: true,
    outline: true,
    outlineColor: '#DEB969',
    outlineWidth: 4,
    sortingOrder: 500,
  });
  const stats = createLabelNode(b, card, {
    name: 'StatsText',
    x: 0,
    y: -57,
    w: 440,
    h: 22,
    text: '共0次旋轉｜最高×1',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'center',
    active: false,
    sortingOrder: 500,
  });

  const hintPill = b.createNode(card, { name: 'HintPill', x: 0, y: -84, w: 300, h: 36 });
  createSpriteNode(b, hintPill, {
    name: 'Bg',
    x: 0,
    y: 0,
    w: 300,
    h: 36,
    frame: 'fg_capsule',
    sliced: true,
    sortingOrder: 491,
  });
  createLabelNode(b, hintPill, {
    name: 'Label',
    x: 0,
    y: 0,
    w: 270,
    h: 24,
    text: '點擊畫面／空白鍵繼續',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'center',
    sortingOrder: 500,
  });

  const sweep = createSpriteNode(b, card, {
    name: 'Sweep',
    x: 0,
    y: 0,
    w: 56,
    h: 280,
    frame: 'fg_sweep',
    sliced: false,
    active: false,
    sortingOrder: 515,
  });

  return b.addComponent(rootId, SCRIPT_TYPES.FreeGameEnd, {
    reelView: null,
    dimNode: ref(getChildId(b, rootId, 'Dim')),
    starDiscNode: ref(getChildId(b, rootId, 'StarDisc')),
    cardNode: ref(card),
    sweepNode: ref(sweep.nodeId),
    eyebrowNode: ref(eyebrow.nodeId),
    titleNode: ref(title.nodeId),
    hintPill: ref(hintPill),
    amountLabel: ref(amount.compId),
    statsLabel: ref(stats.compId),
  });
}

function getChildId(b, parentId, name) {
  const node = b.doc[parentId];
  for (const childRef of node._children) {
    const child = b.doc[childRef.__id__];
    if (child && child._name === name) {
      return childRef.__id__;
    }
  }
  throw new Error(`找不到子節點 ${name}`);
}

// ── 產生 prefab 檔 ───────────────────────────────────────
function buildPrefab(name, rootOptions, buildContent) {
  const b = new DocBuilder(name, true);
  b.alloc({
    __type__: 'cc.Prefab',
    _name: name,
    _objFlags: 0,
    _native: '',
    data: ref(1),
    optimizationPolicy: 0,
    asyncLoadAssets: false,
    persistent: false,
  });
  const rootId = b.createNode(null, { name, ...rootOptions });
  buildContent(b, rootId);
  writeJson(join(PREFAB_DIR, `${name}.prefab`), b.doc);
  return b.doc;
}

buildPrefab('Symbol', { w: 150, h: 150 }, buildSymbolContent);
buildPrefab('TopBar', { w: 1280, h: 76 }, buildTopBarContent);
buildPrefab('ControlBar', { w: 1280, h: 104 }, buildControlBarContent);
buildPrefab('FreeGamePanel', { w: 260, h: 244 }, buildFreeGamePanelContent);
buildPrefab('HelpOverlay', { w: 1280, h: 720 }, buildHelpOverlayContent);

// ── 產生主場景 Slot53.scene ──────────────────────────────
function addSceneGlobals(b) {
  const globals = b.alloc({
    __type__: 'cc.SceneGlobals',
    ambient: null,
    shadows: null,
    _skybox: null,
    fog: null,
    octree: null,
    skin: null,
  });
  const ambient = b.alloc({
    __type__: 'cc.AmbientInfo',
    _skyColorHDR: { __type__: 'cc.Vec4', x: 0, y: 0, z: 0, w: 0.520833125 },
    _skyColor: { __type__: 'cc.Vec4', x: 0, y: 0, z: 0, w: 0.520833125 },
    _skyIllumHDR: 20000,
    _skyIllum: 20000,
    _groundAlbedoHDR: { __type__: 'cc.Vec4', x: 0, y: 0, z: 0, w: 0 },
    _groundAlbedo: { __type__: 'cc.Vec4', x: 0, y: 0, z: 0, w: 0 },
    _skyColorLDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.5, z: 0.8, w: 1 },
    _skyIllumLDR: 20000,
    _groundAlbedoLDR: { __type__: 'cc.Vec4', x: 0.2, y: 0.2, z: 0.2, w: 1 },
  });
  const shadows = b.alloc({
    __type__: 'cc.ShadowsInfo',
    _enabled: false,
    _type: 0,
    _normal: vec3(0, 1, 0),
    _distance: 0,
    _shadowColor: color('#4C4C4C'),
    _maxReceived: 4,
    _size: { __type__: 'cc.Vec2', x: 512, y: 512 },
  });
  const skybox = b.alloc({
    __type__: 'cc.SkyboxInfo',
    _envLightingType: 0,
    _envmapHDR: null,
    _envmap: null,
    _envmapLDR: null,
    _diffuseMapHDR: null,
    _diffuseMapLDR: null,
    _enabled: false,
    _useHDR: true,
  });
  const fog = b.alloc({
    __type__: 'cc.FogInfo',
    _type: 0,
    _fogColor: color('#C8C8C8'),
    _enabled: false,
    _fogDensity: 0.3,
    _fogStart: 0.5,
    _fogEnd: 300,
    _fogAtten: 5,
    _fogTop: 1.5,
    _fogRange: 1.2,
    _accurate: false,
  });
  const octree = b.alloc({
    __type__: 'cc.OctreeInfo',
    _enabled: false,
    _minPos: vec3(-1024, -1024, -1024),
    _maxPos: vec3(1024, 1024, 1024),
    _depth: 8,
  });
  const skin = b.alloc({
    __type__: 'cc.SkinInfo',
    _enabled: false,
    _scale: 5,
  });
  b.doc[globals].ambient = ref(ambient);
  b.doc[globals].shadows = ref(shadows);
  b.doc[globals]._skybox = ref(skybox);
  b.doc[globals].fog = ref(fog);
  b.doc[globals].octree = ref(octree);
  b.doc[globals].skin = ref(skin);
  return globals;
}

function buildScene() {
  const b = new DocBuilder('Slot53', false);
  b.alloc({
    __type__: 'cc.SceneAsset',
    _name: 'Slot53',
    _objFlags: 0,
    _native: '',
    scene: ref(1),
  });
  b.alloc({
    __type__: 'cc.Scene',
    _name: 'Slot53',
    _objFlags: 0,
    _parent: null,
    _children: [],
    _active: true,
    _components: [],
    _prefab: null,
    autoReleaseAssets: false,
    _globals: null,
    _id: SCENE_META.uuid,
  });

  // Canvas
  const canvasId = b.createNode(1, {
    name: 'Canvas',
    x: 640,
    y: 360,
    w: 1280,
    h: 720,
    layer: UI_LAYER,
  });

  // Camera（Canvas 子節點，2D 正交，可見 UI_2D）
  const cameraNodeId = b.createNode(canvasId, {
    name: 'Camera',
    x: 0,
    y: 0,
    ui: false,
    layer: DEFAULT_LAYER,
  });
  const cameraCompId = b.addComponent(cameraNodeId, 'cc.Camera', {
    _projection: 0,
    _priority: 0,
    _fov: 45,
    _fovAxis: 0,
    _orthoHeight: 10,
    _near: 0,
    _far: 2000,
    _color: { __type__: 'cc.Color', r: 0, g: 0, b: 0, a: 255 },
    _depth: 1,
    _stencil: 0,
    _clearFlags: 7,
    _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 },
    _aperture: 19,
    _shutter: 7,
    _iso: 0,
    _screenScale: 1,
    _visibility: 1108344832,
    _targetTexture: null,
  });
  b.addComponent(canvasId, 'cc.Canvas', {
    _cameraComponent: ref(cameraCompId),
    _alignCanvasWithScreen: true,
  });
  b.addComponent(canvasId, 'cc.Widget', {
    _alignFlags: 45,
    _target: null,
    _left: 0,
    _right: 0,
    _top: 0,
    _bottom: 0,
    _horizontalCenter: 0,
    _verticalCenter: 0,
    _isAbsLeft: true,
    _isAbsRight: true,
    _isAbsTop: true,
    _isAbsBottom: true,
    _isAbsHorizontalCenter: true,
    _isAbsVerticalCenter: true,
    _originalWidth: 0,
    _originalHeight: 0,
    _alignMode: 2,
    _lockFlags: 0,
  });

  // Background
  createSpriteNode(b, canvasId, {
    name: 'Background',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    frame: 'bg_stars',
    sliced: false,
    sortingOrder: 0,
  });

  // TopBar
  const topBarNode = b.createNode(canvasId, { name: 'TopBar', x: 0, y: 322, w: 1280, h: 76 });
  const topBarCompId = buildTopBarContent(b, topBarNode);

  // ReelFrame
  createSpriteNode(b, canvasId, {
    name: 'ReelFrame',
    x: -142,
    y: 17,
    w: 818,
    h: 502,
    frame: 'panel_frame',
    sliced: true,
    sortingOrder: 100,
  });

  // ReelView + ColumnsRoot
  const reelViewNode = b.createNode(canvasId, { name: 'ReelView', x: -142, y: 17, w: 782, h: 466 });
  const columnsRoot = b.createNode(reelViewNode, { name: 'ColumnsRoot', x: 0, y: 0, w: 782, h: 466 });
  const reelViewCompId = b.addComponent(reelViewNode, SCRIPT_TYPES.ReelView, {
    symbolPrefab: { __uuid__: PREFAB_UUIDS.Symbol, __expectedType__: 'cc.Prefab' },
    columnsRoot: ref(columnsRoot),
    symbolLibrary: null,
    fxCurtainFrame: spriteFrameRef('fx_curtain'),
    fxWarmFlashFrame: spriteFrameRef('fx_warm_flash'),
    fxStreakFrame: spriteFrameRef('fx_streak'),
    fxRailCyanFrame: spriteFrameRef('fx_rail_cyan'),
    fxRailPurpleFrame: spriteFrameRef('fx_rail_purple'),
    fxArcFrame: spriteFrameRef('fx_arc_line'),
    fxCometCyanFrame: spriteFrameRef('fx_comet_cyan'),
    fxCometPurpleFrame: spriteFrameRef('fx_comet_purple'),
    fxPortFrame: spriteFrameRef('fx_port'),
    fxParticleCyanFrame: spriteFrameRef('fx_particle_cyan'),
    fxParticlePurpleFrame: spriteFrameRef('fx_particle_purple'),
  });

  // 中獎線文字（停輪後輪播每線贏分；預設隱藏）
  const lineWinLabel = createLabelNode(b, canvasId, {
    name: 'LineWinLabel',
    x: -142,
    y: -245,
    w: 700,
    h: 20,
    text: '',
    fontSize: 16,
    lineHeight: 20,
    color: '#DEB969',
    align: 'center',
    valign: 'center',
    bold: true,
    active: false,
    sortingOrder: 360,
  });

  // Sidebar
  const sidebar = b.createNode(canvasId, { name: 'Sidebar', x: 486, y: 17, w: 260, h: 502 });

  const freeGameNode = b.createNode(sidebar, {
    name: 'FreeGamePanel',
    x: 0,
    y: 129,
    w: 260,
    h: 244,
    active: false,
  });
  const freeGameCompId = buildFreeGamePanelContent(b, freeGameNode);

  const infoCard = createSpriteNode(b, sidebar, {
    name: 'BetInfoCard',
    x: 0,
    y: -112,
    w: 260,
    h: 220,
    frame: 'panel_alt',
    sliced: true,
    sortingOrder: 100,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'Title',
    x: 0,
    y: 78,
    w: 220,
    h: 28,
    text: '下注資訊',
    fontSize: 20,
    lineHeight: 26,
    color: '#DEB969',
    align: 'left',
    bold: true,
    sortingOrder: 300,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'BetName',
    x: -58,
    y: 34,
    w: 120,
    h: 24,
    text: '目前下注',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'left',
    sortingOrder: 300,
  });
  const betValue = createLabelNode(b, infoCard.nodeId, {
    name: 'BetValue',
    x: 72,
    y: 34,
    w: 90,
    h: 26,
    text: '-',
    fontSize: 20,
    lineHeight: 24,
    color: '#F4F7FF',
    align: 'right',
    bold: true,
    sortingOrder: 300,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'LineName',
    x: -58,
    y: -8,
    w: 120,
    h: 24,
    text: '線注（每線）',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'left',
    sortingOrder: 300,
  });
  const lineValue = createLabelNode(b, infoCard.nodeId, {
    name: 'LineValue',
    x: 72,
    y: -8,
    w: 90,
    h: 26,
    text: '-',
    fontSize: 20,
    lineHeight: 24,
    color: '#F4F7FF',
    align: 'right',
    bold: true,
    sortingOrder: 300,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'LinesName',
    x: -58,
    y: -50,
    w: 120,
    h: 24,
    text: '賠付線',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'left',
    sortingOrder: 300,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'LinesValue',
    x: 72,
    y: -50,
    w: 90,
    h: 26,
    text: '10 條',
    fontSize: 20,
    lineHeight: 24,
    color: '#F4F7FF',
    align: 'right',
    bold: true,
    sortingOrder: 300,
  });
  createLabelNode(b, infoCard.nodeId, {
    name: 'Note',
    x: 0,
    y: -86,
    w: 220,
    h: 38,
    text: '線注 = 總下注 ÷ 10\n左起連續 3 個以上相同符號派彩',
    fontSize: 13,
    lineHeight: 17,
    color: '#6F82AD',
    align: 'left',
    valign: 'top',
    wrap: true,
    sortingOrder: 300,
  });

  // 演出期間的全畫面點擊跳過層（無渲染元件；位於 ControlBar 之前，ControlBar 按鈕優先）
  const skipCatcherId = b.createNode(canvasId, {
    name: 'SkipCatcher',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    active: false,
  });

  // ControlBar
  const controlBarNode = b.createNode(canvasId, { name: 'ControlBar', x: 0, y: -308, w: 1280, h: 104 });
  const controlBarCompId = buildControlBarContent(b, controlBarNode);

  // 提示訊息（餘額不足／再觸發／倍率升級；預設隱藏）
  const toast = createSpriteNode(b, canvasId, {
    name: 'Toast',
    x: 0,
    y: 0,
    w: 520,
    h: 64,
    frame: 'panel_alt',
    sliced: true,
    active: false,
    sortingOrder: 355,
  });
  const toastLabel = createLabelNode(b, toast.nodeId, {
    name: 'Label',
    x: 0,
    y: 0,
    w: 480,
    h: 40,
    text: '',
    fontSize: 24,
    lineHeight: 28,
    color: '#DEB969',
    align: 'center',
    valign: 'center',
    bold: true,
    sortingOrder: 360,
  });

  // HelpOverlay（預設隱藏）
  const helpOverlayNode = b.createNode(canvasId, {
    name: 'HelpOverlay',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    active: false,
  });
  const helpOverlayCompId = buildHelpOverlayContent(b, helpOverlayNode);

  // 全屏演出橫幅（BIG WIN／MEGA WIN／免費遊戲觸發與結算；預設隱藏）
  const bannerNode = b.createNode(canvasId, {
    name: 'BannerOverlay',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    active: false,
  });
  createSpriteNode(b, bannerNode, {
    name: 'Mask',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    frame: 'mask',
    sliced: false,
    sortingOrder: 430,
  });
  const bannerTitle = createLabelNode(b, bannerNode, {
    name: 'Title',
    x: 0,
    y: 80,
    w: 1000,
    h: 70,
    text: 'BIG WIN',
    fontSize: 30,
    lineHeight: 38,
    color: '#DEB969',
    align: 'center',
    valign: 'center',
    bold: true,
    sortingOrder: 440,
  });
  const bannerAmount = createLabelNode(b, bannerNode, {
    name: 'Amount',
    x: 0,
    y: -10,
    w: 1000,
    h: 70,
    text: '0',
    fontSize: 30,
    lineHeight: 38,
    color: '#F4F7FF',
    align: 'center',
    valign: 'center',
    bold: true,
    sortingOrder: 441,
  });
  const bannerHint = createLabelNode(b, bannerNode, {
    name: 'Hint',
    x: 0,
    y: -100,
    w: 800,
    h: 30,
    text: '點擊或按空白鍵跳過',
    fontSize: 15,
    lineHeight: 20,
    color: '#9FB2DB',
    align: 'center',
    valign: 'center',
    sortingOrder: 442,
  });

  // 免費遊戲報獎畫面（預設隱藏；放在最後，全畫面點擊層擋住底部按鈕）
  const freeGameIntroNode = b.createNode(canvasId, {
    name: 'FreeGameIntro',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    active: false,
  });
  const freeGameIntroCompId = buildFreeGameIntroContent(b, freeGameIntroNode, -142, 17);
  b.doc[freeGameIntroCompId].reelView = ref(reelViewCompId);
  b.doc[freeGameIntroCompId].freeGamePanel = ref(freeGameCompId);
  b.addComponent(freeGameIntroNode, 'cc.BlockInputEvents', {});

  // 免費遊戲結束結算卡（與報獎互斥顯示；放在最後，全畫面點擊層擋住底部按鈕）
  const freeGameEndNode = b.createNode(canvasId, {
    name: 'FreeGameEnd',
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    active: false,
  });
  const freeGameEndCompId = buildFreeGameEndContent(b, freeGameEndNode, -142, 17);
  b.doc[freeGameEndCompId].reelView = ref(reelViewCompId);
  b.addComponent(freeGameEndNode, 'cc.BlockInputEvents', {});

  // Canvas：Slot53App + SymbolLibrary
  const appCompId = b.addComponent(canvasId, SCRIPT_TYPES.Slot53App, {
    topBar: ref(topBarCompId),
    controlBar: ref(controlBarCompId),
    reelView: ref(reelViewCompId),
    freeGamePanel: ref(freeGameCompId),
    helpOverlay: ref(helpOverlayCompId),
    symbolLibrary: null,
    betInfoBetLabel: ref(betValue.compId),
    betInfoLineBetLabel: ref(lineValue.compId),
    lineWinLabel: ref(lineWinLabel.compId),
    toastNode: ref(toast.nodeId),
    toastLabel: ref(toastLabel.compId),
    bannerOverlay: ref(bannerNode),
    bannerTitle: ref(bannerTitle.compId),
    bannerAmount: ref(bannerAmount.compId),
    bannerHint: ref(bannerHint.compId),
    skipCatcher: ref(skipCatcherId),
    freeGameIntro: ref(freeGameIntroCompId),
    freeGameEnd: ref(freeGameEndCompId),
  });
  const symbolLibraryCompId = b.addComponent(canvasId, SCRIPT_TYPES.SymbolLibrary, {
    planet: spriteFrameRef('symbol_planet'),
    ship: spriteFrameRef('symbol_ship'),
    rover: spriteFrameRef('symbol_rover'),
    drill: spriteFrameRef('symbol_drill'),
    crystal: spriteFrameRef('symbol_crystal'),
    gold: spriteFrameRef('symbol_gold'),
    silver: spriteFrameRef('symbol_silver'),
    copper: spriteFrameRef('symbol_copper'),
    wild: spriteFrameRef('symbol_wild'),
    scatter: spriteFrameRef('symbol_scatter'),
    money: spriteFrameRef('symbol_money'),
  });
  b.doc[appCompId].symbolLibrary = ref(symbolLibraryCompId);
  b.doc[reelViewCompId].symbolLibrary = ref(symbolLibraryCompId);

  // Scene globals
  const globalsId = addSceneGlobals(b);
  b.doc[1]._globals = ref(globalsId);

  writeJson(SCENE_PATH, b.doc);
}

buildScene();

console.log(`generated ${PREFABS.length} prefabs, 1 scene, updated ${Object.keys(NINE_SLICE_BORDERS).length} PNG meta borders`);
for (const name of PREFABS) {
  console.log(`- ${name}.prefab uuid=${PREFAB_UUIDS[name]}`);
}
console.log(`- Slot53.scene uuid=${SCENE_META.uuid}`);
