// 參照驗證腳本：檢查 prefab / scene 的所有 UUID、__id__、@property 指派、節點階層與隱藏狀態
// 執行：node tools/verify-refs.mjs
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const PREFAB_DIR = join(ASSETS, 'prefabs', 'slot53');
const TEX_ROOT = join(ASSETS, 'textures', 'slot53');
const ATLAS_PAC_PATH = join(TEX_ROOT, 'slot53-all.pac');
const SCENE_PATH = join(ASSETS, 'scenes', 'Slot53.scene');
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const PREFAB_NAMES = ['Symbol', 'TopBar', 'ControlBar', 'FreeGamePanel', 'HelpOverlay'];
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

const errors = [];
let checksRun = 0;
function fail(message) {
  errors.push(message);
}
function check(condition, message) {
  checksRun += 1;
  if (!condition) {
    fail(message);
  }
  return !!condition;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function compressUuid(uuid) {
  const hex = uuid.replace(/-/g, '');
  let out = hex.slice(0, 5);
  for (let i = 5; i < 32; i += 3) {
    const n = parseInt(hex.slice(i, i + 3), 16);
    out += BASE64[(n >> 6) & 63] + BASE64[n & 63];
  }
  return out;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const rel = (file) => relative(ROOT, file).replace(/\\/g, '/');

// ── 1. 掃描全部 .meta，建立 UUID 索引 ─────────────────────
const topUuids = new Map();
const compressedScriptTypes = new Map();
const duplicateUuids = [];
const allFiles = walk(ASSETS);
const metaFiles = allFiles.filter((f) => f.endsWith('.meta'));

for (const file of metaFiles) {
  let meta;
  try {
    meta = readJson(file);
  } catch (err) {
    fail(`meta 無法解析: ${rel(file)} (${err.message})`);
    continue;
  }
  if (!meta.uuid) {
    continue;
  }
  if (topUuids.has(meta.uuid)) {
    duplicateUuids.push(`${meta.uuid}: ${rel(topUuids.get(meta.uuid).path)} 與 ${rel(file)}`);
  }
  topUuids.set(meta.uuid, { path: file, meta });
  if (meta.importer === 'typescript') {
    compressedScriptTypes.set(compressUuid(meta.uuid), { name: file.replace(/\\/g, '/').split('/').pop().replace(/\.ts\.meta$/, ''), path: file });
  }
}
check(duplicateUuids.length === 0, `UUID 重複: ${duplicateUuids.join('; ')}`);

function resolveUuid(uuid) {
  if (typeof uuid !== 'string' || uuid.length === 0) {
    return null;
  }
  const at = uuid.indexOf('@');
  if (at >= 0) {
    const base = uuid.slice(0, at);
    const subId = uuid.slice(at + 1);
    const baseEntry = topUuids.get(base);
    if (!baseEntry) {
      return null;
    }
    const sub = baseEntry.meta.subMetas ? baseEntry.meta.subMetas[subId] : null;
    if (!sub || sub.uuid !== uuid) {
      return null;
    }
    return { entry: baseEntry, sub };
  }
  const entry = topUuids.get(uuid);
  return entry ? { entry, sub: null } : null;
}

const scriptTypes = {};
for (const name of SCRIPT_NAMES) {
  const metaPath = join(ASSETS, 'scripts', 'slot53', `${name}.ts.meta`);
  if (!check(existsSync(metaPath), `缺少腳本 meta: ${rel(metaPath)}`)) {
    continue;
  }
  scriptTypes[name] = compressUuid(readJson(metaPath).uuid);
}
const scriptNameByType = new Map(Object.entries(scriptTypes).map(([name, type]) => [type, name]));

// ── 2. PNG .meta 檢查（sprite-frame 型別、9-slice border）──
const EXPECTED_BORDERS = {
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
const imageMetaByName = {};
for (const file of metaFiles) {
  if (!file.endsWith('.png.meta')) {
    continue;
  }
  const meta = readJson(file);
  const name = file.replace(/\\/g, '/').split('/').pop().replace(/\.png\.meta$/, '');
  imageMetaByName[name] = { file, meta };
  check(meta.userData && meta.userData.type === 'sprite-frame', `${rel(file)} userData.type 應為 sprite-frame`);
  const sfKeys = Object.keys(meta.subMetas || {}).filter((key) => meta.subMetas[key].importer === 'sprite-frame');
  check(sfKeys.length === 1, `${rel(file)} 應有 1 個 sprite-frame subMeta`);
  if (sfKeys.length === 1) {
    const ud = meta.subMetas[sfKeys[0]].userData;
    if (EXPECTED_BORDERS[name] !== undefined) {
      const b = EXPECTED_BORDERS[name];
      check(
        ud.borderTop === b && ud.borderBottom === b && ud.borderLeft === b && ud.borderRight === b,
        `${rel(file)} 9-slice border 應為 ${b}（實際 ${ud.borderLeft}/${ud.borderRight}/${ud.borderTop}/${ud.borderBottom}）`,
      );
    }
  }
}

// ── 3. 文件載入與通用參照檢查 ─────────────────────────────
const filesToCheck = [
  SCENE_PATH,
  ...PREFAB_NAMES.map((name) => join(PREFAB_DIR, `${name}.prefab`)),
];
const docs = {};
let idRefCount = 0;
let uuidRefCount = 0;
let customPropCount = 0;

function walkRefs(value, path, onId, onUuid) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkRefs(item, `${path}[${index}]`, onId, onUuid));
    return;
  }
  if (!value || typeof value !== 'object') {
    return;
  }
  if (Object.prototype.hasOwnProperty.call(value, '__id__')) {
    onId(value.__id__, path);
  }
  if (Object.prototype.hasOwnProperty.call(value, '__uuid__')) {
    onUuid(value.__uuid__, path);
  }
  for (const [key, child] of Object.entries(value)) {
    walkRefs(child, `${path}.${key}`, onId, onUuid);
  }
}

for (const file of filesToCheck) {
  if (!check(existsSync(file), `缺少檔案: ${rel(file)}`)) {
    continue;
  }
  let doc;
  try {
    doc = readJson(file);
  } catch (err) {
    fail(`JSON 無法解析: ${rel(file)} (${err.message})`);
    continue;
  }
  check(Array.isArray(doc), `${rel(file)} 應為陣列`);
  docs[file] = doc;
  walkRefs(doc, rel(file), (id, path) => {
    idRefCount += 1;
    check(Number.isInteger(id) && id >= 0 && id < doc.length, `${path} __id__=${id} 超出範圍 (0..${doc.length - 1})`);
  }, (uuid, path) => {
    uuidRefCount += 1;
    check(resolveUuid(uuid) !== null, `${path} UUID 找不到對應 meta: ${uuid}`);
  });
}

const AUX_TYPES = new Set([
  'cc.Node',
  'cc.Scene',
  'cc.SceneAsset',
  'cc.Prefab',
  'cc.PrefabInfo',
  'cc.CompPrefabInfo',
  'cc.SceneGlobals',
  'cc.AmbientInfo',
  'cc.ShadowsInfo',
  'cc.SkyboxInfo',
  'cc.FogInfo',
  'cc.OctreeInfo',
  'cc.SkinInfo',
  'cc.Color',
  'cc.Vec2',
  'cc.Vec3',
  'cc.Vec4',
  'cc.Quat',
  'cc.Size',
  'cc.Rect',
]);

function isComponent(obj) {
  return obj && typeof obj === 'object' && typeof obj.__type__ === 'string'
    && !AUX_TYPES.has(obj.__type__) && !obj.__type__.startsWith('cc.')
    ? true
    : obj && typeof obj === 'object' && typeof obj.__type__ === 'string'
      && obj.__type__.startsWith('cc.') && !AUX_TYPES.has(obj.__type__) && Object.prototype.hasOwnProperty.call(obj, 'node');
}

function nodeChildren(doc, nodeId) {
  const node = doc[nodeId];
  if (!node || !Array.isArray(node._children)) {
    return [];
  }
  return node._children.map((c) => c.__id__);
}

function treeNames(doc, nodeId) {
  const node = doc[nodeId];
  const children = nodeChildren(doc, nodeId);
  if (children.length === 0) {
    return node._name;
  }
  return `${node._name}(${children.map((id) => treeNames(doc, id)).join(', ')})`;
}

function findChildByName(doc, parentId, name) {
  for (const id of nodeChildren(doc, parentId)) {
    if (doc[id]._name === name) {
      return id;
    }
  }
  return null;
}

function getPath(doc, rootId, path) {
  let current = rootId;
  for (const part of path) {
    if (current === null) {
      return null;
    }
    current = findChildByName(doc, current, part);
  }
  return current;
}

function componentOfType(doc, nodeId, type) {
  const node = doc[nodeId];
  if (!node || !Array.isArray(node._components)) {
    return null;
  }
  for (const c of node._components) {
    const comp = doc[c.__id__];
    if (comp && comp.__type__ === type) {
      return c.__id__;
    }
  }
  return null;
}

function getComponentById(doc, compId) {
  return doc[compId];
}

function checkNodeAndComponents(file, doc, isPrefab, rootNodeId) {
  const fileLabel = rel(file);
  const nodes = [];
  for (let i = 0; i < doc.length; i += 1) {
    if (doc[i] && doc[i].__type__ === 'cc.Node') {
      nodes.push(i);
    }
  }
  const visited = new Set();
  const walkNodes = (nodeId) => {
    if (visited.has(nodeId)) {
      fail(`${fileLabel}: 節點圖有環或重複參照 @${nodeId}`);
      return;
    }
    visited.add(nodeId);
    const node = doc[nodeId];
    for (const c of node._children) {
      const child = doc[c.__id__];
      check(child && child.__type__ === 'cc.Node', `${fileLabel}: 節點 ${node._name} 的 _children 參照非 Node @${c.__id__}`);
      if (child) {
        check(child._parent && child._parent.__id__ === nodeId, `${fileLabel}: ${node._name}/${child._name} _parent 不一致`);
      }
      walkNodes(c.__id__);
    }
    let hasUiTransform = false;
    for (const c of node._components) {
      const comp = doc[c.__id__];
      check(comp && comp.node && comp.node.__id__ === nodeId, `${fileLabel}: 元件 @${c.__id__} 的 node 反參照不一致`);
      if (comp && comp.__type__ === 'cc.UITransform') {
        hasUiTransform = true;
      }
      if (isPrefab) {
        check(comp.__prefab && doc[comp.__prefab.__id__] && doc[comp.__prefab.__id__].__type__ === 'cc.CompPrefabInfo', `${fileLabel}: 元件 ${comp.__type__} 缺少 CompPrefabInfo`);
        check(comp._id === '', `${fileLabel}: prefab 元件 _id 應為空字串`);
      } else {
        check(comp.__prefab === null, `${fileLabel}: scene 元件 __prefab 應為 null`);
        check(typeof comp._id === 'string' && comp._id.length > 0, `${fileLabel}: scene 元件缺少 _id`);
      }
    }
    if (node._name !== 'Camera') {
      check(hasUiTransform, `${fileLabel}: 節點 ${node._name} 缺少 cc.UITransform`);
    }
    if (isPrefab) {
      check(node._prefab && doc[node._prefab.__id__] && doc[node._prefab.__id__].__type__ === 'cc.PrefabInfo', `${fileLabel}: 節點 ${node._name} 缺少 PrefabInfo`);
      check(node._id === '', `${fileLabel}: prefab 節點 ${node._name} _id 應為空字串`);
      if (node._prefab) {
        const info = doc[node._prefab.__id__];
        check(info.root && info.root.__id__ === 1, `${fileLabel}: ${node._name} PrefabInfo.root 應指向根節點 1`);
        check(info.asset && info.asset.__id__ === 0, `${fileLabel}: ${node._name} PrefabInfo.asset 應指向 0`);
        check(typeof info.fileId === 'string' && info.fileId.length > 0, `${fileLabel}: ${node._name} PrefabInfo.fileId 為空`);
      }
    } else {
      check(node._prefab === null, `${fileLabel}: scene 節點 ${node._name} _prefab 應為 null`);
      check(typeof node._id === 'string' && node._id.length > 0, `${fileLabel}: scene 節點 ${node._name} 缺少 _id`);
    }
  };
  if (rootNodeId !== null) {
    walkNodes(rootNodeId);
    check(visited.size === nodes.length, `${fileLabel}: 有 ${nodes.length - visited.size} 個節點未被根節點連結`);
  }
  // 唯一 fileId / _id
  const seen = new Set();
  for (let i = 0; i < doc.length; i += 1) {
    const obj = doc[i];
    if (!obj) {
      continue;
    }
    if (obj.__type__ === 'cc.PrefabInfo' || obj.__type__ === 'cc.CompPrefabInfo') {
      check(!seen.has(obj.fileId), `${fileLabel}: fileId 重複 ${obj.fileId}`);
      seen.add(obj.fileId);
    }
    if (!isPrefab && (obj.__type__ === 'cc.Node' || isComponent(obj))) {
      check(!seen.has(obj._id), `${fileLabel}: scene _id 重複 ${obj._id}`);
      seen.add(obj._id);
    }
  }
  // 元件 @property 參照必須存在（Button target、Canvas camera）
  for (let i = 0; i < doc.length; i += 1) {
    const obj = doc[i];
    if (obj && obj.__type__ === 'cc.Button') {
      check(obj._transition === 2, `${fileLabel}: Button @${i} transition 應為 SPRITE(2)`);
      check(Array.isArray(obj.clickEvents) && obj.clickEvents.length === 0, `${fileLabel}: Button @${i} clickEvents 應為空`);
      for (const key of ['_normalSprite', '_pressedSprite', '_disabledSprite']) {
        const val = obj[key];
        check(val && val.__uuid__ && resolveUuid(val.__uuid__), `${fileLabel}: Button @${i} ${key} 無效`);
      }
      const targetId = obj._target && obj._target.__id__;
      check(doc[targetId] && doc[targetId].__type__ === 'cc.Node', `${fileLabel}: Button @${i} _target 無效`);
      if (doc[targetId]) {
        check(componentOfType(doc, targetId, 'cc.Button') === i, `${fileLabel}: Button @${i} _target 未對應自身按鈕`);
        check(componentOfType(doc, targetId, 'cc.Sprite') !== null, `${fileLabel}: Button @${i} 的節點缺少 Sprite`);
      }
    }
    if (obj && obj.__type__ === 'cc.Label') {
      check(typeof obj._string === 'string', `${fileLabel}: Label @${i} _string 型別錯誤`);
      check(obj._fontSize > 0 && obj._lineHeight > 0, `${fileLabel}: Label @${i} 字級/行高無效`);
      check(obj._color && obj._color.__type__ === 'cc.Color', `${fileLabel}: Label @${i} 缺少 _color`);
    }
  }
}

// ── 4. 各 prefab / scene 基本結構與 meta ───────────────────
for (const name of PREFAB_NAMES) {
  const file = join(PREFAB_DIR, `${name}.prefab`);
  const doc = docs[file];
  const metaFile = `${file}.meta`;
  if (!check(existsSync(metaFile), `缺少 prefab meta: ${rel(metaFile)}`)) {
    continue;
  }
  const meta = readJson(metaFile);
  check(meta.importer === 'prefab', `${rel(metaFile)} importer 應為 prefab`);
  check(meta.userData && meta.userData.syncNodeName === name, `${rel(metaFile)} syncNodeName 應為 ${name}`);
  if (!doc) {
    continue;
  }
  check(doc[0] && doc[0].__type__ === 'cc.Prefab', `${rel(file)}[0] 應為 cc.Prefab`);
  check(doc[0].data && doc[0].data.__id__ === 1, `${rel(file)} Prefab.data 應指向 1`);
  check(doc[0]._name === name, `${rel(file)} Prefab._name 應為 ${name}`);
  check(doc[1] && doc[1].__type__ === 'cc.Node' && doc[1]._name === name, `${rel(file)}[1] 應為根節點 ${name}`);
  checkNodeAndComponents(file, doc, true, 1);
}

for (const dir of [join(ASSETS, 'prefabs'), PREFAB_DIR, join(ASSETS, 'scenes')]) {
  const metaPath = `${dir}.meta`;
  if (check(existsSync(metaPath), `缺少資料夾 meta: ${rel(metaPath)}`)) {
    const meta = readJson(metaPath);
    check(meta.importer === 'directory', `${rel(metaPath)} importer 應為 directory`);
    check(typeof meta.uuid === 'string' && meta.uuid.length > 0, `${rel(metaPath)} 缺少 uuid`);
  }
}

const sceneDoc = docs[SCENE_PATH];
check(existsSync(`${SCENE_PATH}.meta`), '缺少 assets/scenes/Slot53.scene.meta');
if (sceneDoc) {
  const sceneMeta = readJson(`${SCENE_PATH}.meta`);
  check(sceneMeta.importer === 'scene', 'Slot53.scene.meta importer 應為 scene');
  check(sceneDoc[0] && sceneDoc[0].__type__ === 'cc.SceneAsset', 'Slot53.scene[0] 應為 cc.SceneAsset');
  check(sceneDoc[0].scene && sceneDoc[0].scene.__id__ === 1, 'Slot53.scene SceneAsset.scene 應指向 1');
  check(sceneDoc[1] && sceneDoc[1].__type__ === 'cc.Scene', 'Slot53.scene[1] 應為 cc.Scene');
  check(sceneDoc[1]._id === sceneMeta.uuid, 'Slot53.scene Scene._id 應等於 scene meta uuid');
  const canvasId = sceneDoc[1]._children[0] && sceneDoc[1]._children[0].__id__;
  check(sceneDoc[1]._children.length === 1 && sceneDoc[canvasId] && sceneDoc[canvasId]._name === 'Canvas', 'Slot53.scene 根層應只有 Canvas');
  checkNodeAndComponents(SCENE_PATH, sceneDoc, false, canvasId ?? null);
} else {
  // still allow later checks to report cleanly
}

// ── 5. 節點階層檢查（對照 EDITOR-ASSEMBLY.md）──────────────
const SUBTREES = {
  Symbol: {
    Icon: {},
    AmountLabel: {},
    SpecialLabel: {},
  },
  TopBar: {
    Bg: {},
    Title: {},
    TitleEn: {},
    BalanceCard: { Name: {}, Value: {} },
    BetCard: { Name: {}, Value: {} },
    WinCard: { Name: {}, Value: {} },
  },
  ControlBar: {
    Bg: {},
    BetMinus: { Label: {} },
    BetPill: { Caption: {}, Value: {} },
    BetPlus: { Label: {} },
    StartButton: { Label: {} },
    AutoButton: { Label: {} },
    SpeedButton: { Label: {} },
    SoundButton: { Label: {} },
    HelpButton: { Label: {} },
  },
  FreeGamePanel: {
    Bg: {},
    Title: {},
    RemainingName: {},
    RemainingValue: {},
    MultiplierName: {},
    MultiplierValue: {},
    TotalWinName: {},
    TotalWinValue: {},
    ProgressLabel: {},
    ProgressBar: { ProgressFill: {} },
    Note: {},
  },
  HelpOverlay: {
    Mask: {},
    Panel: {
      Title: {},
      LineContent: {},
      PaytableContent: {},
      RulesContent: {},
      CloseButton: { Label: {} },
    },
  },
};

function expectedTreeString(name, subtree) {
  const keys = Object.keys(subtree);
  if (keys.length === 0) {
    return name;
  }
  return `${name}(${keys.map((key) => expectedTreeString(key, subtree[key])).join(', ')})`;
}

for (const name of PREFAB_NAMES) {
  const doc = docs[join(PREFAB_DIR, `${name}.prefab`)];
  if (!doc) {
    continue;
  }
  const actual = treeNames(doc, 1);
  const expected = expectedTreeString(name, SUBTREES[name]);
  check(actual === expected, `${name}.prefab 節點階層不符\n  預期: ${expected}\n  實際: ${actual}`);
}

if (sceneDoc) {
  const canvasId = findChildByName(sceneDoc, 1, 'Canvas');
  const expectedScene = `${sceneDoc[1]._name}(Canvas(Camera, Background, TopBar(Bg, Title, TitleEn, BalanceCard(Name, Value), BetCard(Name, Value), WinCard(Name, Value)), ReelFrame, ReelView(ColumnsRoot), LineWinLabel, Sidebar(FreeGamePanel(Bg, Title, RemainingName, RemainingValue, MultiplierName, MultiplierValue, TotalWinName, TotalWinValue, ProgressLabel, ProgressBar(ProgressFill), Note), BetInfoCard(Title, BetName, BetValue, LineName, LineValue, LinesName, LinesValue, Note)), SkipCatcher, ControlBar(Bg, BetMinus(Label), BetPill(Caption, Value), BetPlus(Label), StartButton(Label), AutoButton(Label), SpeedButton(Label), SoundButton(Label), HelpButton(Label)), Toast(Label), HelpOverlay(Mask, Panel(Title, LineContent, PaytableContent, RulesContent, CloseButton(Label))), BannerOverlay(Mask, Title, Amount, Hint), FreeGameIntro(Dim, Trails, StarDisc, Card(Bg, Border, CornerTL, CornerTR, CornerBL, CornerBR, LeftLine, RightLine, Eyebrow, Title, CountNumber, CountSuffix, RuleText, PayoutPill(Bg, Label), HintPill(Bg, Label)), Sweep, Stardust, GoldDots, RetriggerBanner(Bg, Label)), FreeGameEnd(Dim, StarDisc, Card(Bg, Border, CornerTL, CornerTR, CornerBL, CornerBR, LeftLine, RightLine, Eyebrow, Title, AmountNumber, StatsText, HintPill(Bg, Label), Sweep))))`;
  const actualScene = treeNames(sceneDoc, 1);
  check(actualScene === expectedScene, `Slot53.scene 節點階層不符\n  預期: ${expectedScene}\n  實際: ${actualScene}`);
  void canvasId;
}

// ── 6. 關鍵節點尺寸 / 位置 / 隱藏狀態 ─────────────────────
function nodeAt(doc, rootId, path) {
  return path.length === 0 ? rootId : getPath(doc, rootId, path);
}

function expectNode(doc, rootId, fileLabel, path, expected) {
  const id = nodeAt(doc, rootId, path);
  const label = `${fileLabel} ${path.length ? path.join('/') : '(root)'}`;
  if (!check(id !== null && doc[id], `${label} 找不到節點`)) {
    return null;
  }
  const node = doc[id];
  if (expected.w !== undefined || expected.h !== undefined) {
    const ui = doc[componentOfType(doc, id, 'cc.UITransform')];
    const sx = node._lscale ? node._lscale.x : 1;
    const sy = node._lscale ? node._lscale.y : 1;
    const visualW = ui ? ui._contentSize.width * sx : NaN;
    const visualH = ui ? ui._contentSize.height * sy : NaN;
    check(ui && visualW === expected.w && visualH === expected.h,
      `${label} 視覺尺寸應為 ${expected.w}×${expected.h}（實際 ${ui ? `${visualW}×${visualH}（contentSize ${ui._contentSize.width}×${ui._contentSize.height}, scale ${sx},${sy}）` : '無 UITransform'}）`);
    if (expected.ax !== undefined || expected.ay !== undefined) {
      check(ui && ui._anchorPoint.x === expected.ax && ui._anchorPoint.y === expected.ay,
        `${label} anchor 應為 (${expected.ax}, ${expected.ay})`);
    }
  }
  if (expected.x !== undefined || expected.y !== undefined) {
    check(node._lpos.x === expected.x && node._lpos.y === expected.y,
      `${label} 位置應為 (${expected.x}, ${expected.y})（實際 (${node._lpos.x}, ${node._lpos.y})）`);
  }
  if (expected.active !== undefined) {
    check(node._active === expected.active, `${label} active 應為 ${expected.active}`);
  }
  return id;
}

for (const name of PREFAB_NAMES) {
  const file = join(PREFAB_DIR, `${name}.prefab`);
  const doc = docs[file];
  if (!doc) {
    continue;
  }
  const label = rel(file);
  if (name === 'Symbol') {
    expectNode(doc, 1, label, [], { w: 150, h: 150, active: true });
    expectNode(doc, 1, label, ['Icon'], { w: 150, h: 150, x: 0, y: 0 });
    expectNode(doc, 1, label, ['AmountLabel'], { w: 120, h: 34, x: 0, y: -52 });
    expectNode(doc, 1, label, ['SpecialLabel'], { w: 120, h: 22, x: 0, y: -52 });
  } else if (name === 'TopBar') {
    expectNode(doc, 1, label, [], { w: 1280, h: 76 });
  } else if (name === 'ControlBar') {
    expectNode(doc, 1, label, [], { w: 1280, h: 104 });
    expectNode(doc, 1, label, ['BetMinus'], { w: 64, h: 64, x: -467, y: 0 });
    expectNode(doc, 1, label, ['BetPill'], { w: 118, h: 64, x: -364, y: 0 });
    expectNode(doc, 1, label, ['BetPlus'], { w: 64, h: 64, x: -261, y: 0 });
    expectNode(doc, 1, label, ['StartButton'], { w: 190, h: 66, x: -122, y: 0 });
  } else if (name === 'FreeGamePanel') {
    expectNode(doc, 1, label, [], { w: 260, h: 244, active: true });
    expectNode(doc, 1, label, ['ProgressBar'], { w: 196, h: 16, x: 0, y: -70 });
    expectNode(doc, 1, label, ['ProgressBar', 'ProgressFill'], { w: 196, h: 16, x: -98, y: 0, ax: 0, ay: 0.5, active: false });
  } else if (name === 'HelpOverlay') {
    expectNode(doc, 1, label, [], { w: 1280, h: 720, active: true });
    expectNode(doc, 1, label, ['Panel'], { w: 1120, h: 640, x: 0, y: 0 });
    expectNode(doc, 1, label, ['Panel', 'LineContent'], { w: 290, h: 360, x: -405, y: 85 });
    expectNode(doc, 1, label, ['Panel', 'PaytableContent'], { w: 300, h: 500, x: -80, y: 55 });
    expectNode(doc, 1, label, ['Panel', 'RulesContent'], { w: 440, h: 550, x: 322, y: 0 });
  }
}

// 下注區對稱：－鈕／下注框／＋鈕左右間距相等（各 12px），－／＋鈕同尺寸
function nodeVisualRect(doc, nodeId) {
  const node = doc[nodeId];
  const uiId = componentOfType(doc, nodeId, 'cc.UITransform');
  if (!node || uiId === null) {
    return null;
  }
  const ui = doc[uiId];
  const w = ui._contentSize.width * (node._lscale ? node._lscale.x : 1);
  const h = ui._contentSize.height * (node._lscale ? node._lscale.y : 1);
  const ax = ui._anchorPoint.x;
  const ay = ui._anchorPoint.y;
  const x = node._lpos.x;
  const y = node._lpos.y;
  return { left: x - ax * w, right: x + (1 - ax) * w, bottom: y - ay * h, top: y + (1 - ay) * h, w, h };
}

for (const [file, rootId] of [
  [join(PREFAB_DIR, 'ControlBar.prefab'), 1],
  [SCENE_PATH, getPath(sceneDoc || [], 1, ['Canvas', 'ControlBar'])],
]) {
  const doc = docs[file];
  if (!doc || rootId === null || !Number.isInteger(rootId)) {
    continue;
  }
  const tag = rel(file);
  const minusId = getPath(doc, rootId, ['BetMinus']);
  const pillId = getPath(doc, rootId, ['BetPill']);
  const plusId = getPath(doc, rootId, ['BetPlus']);
  if (!check(minusId !== null && pillId !== null && plusId !== null, `${tag} 下注區缺少 BetMinus／BetPill／BetPlus`)) {
    continue;
  }
  const minus = nodeVisualRect(doc, minusId);
  const pill = nodeVisualRect(doc, pillId);
  const plus = nodeVisualRect(doc, plusId);
  if (!check(!!minus && !!pill && !!plus, `${tag} 下注區節點缺少 UITransform`)) {
    continue;
  }
  const leftGap = pill.left - minus.right;
  const rightGap = plus.left - pill.right;
  check(
    Math.abs(leftGap - rightGap) < 0.01,
    `${tag} 下注區間距應左右相等（左 ${leftGap.toFixed(2)}、右 ${rightGap.toFixed(2)}）`,
  );
  check(
    Math.abs(leftGap - 12) < 0.01 && Math.abs(rightGap - 12) < 0.01,
    `${tag} 下注區間距應各為 12px（目前左 ${leftGap.toFixed(2)}、右 ${rightGap.toFixed(2)}）`,
  );
  check(
    Math.abs(minus.w - plus.w) < 0.01 && Math.abs(minus.h - plus.h) < 0.01,
    `${tag} －／＋鈕應同尺寸（－ ${minus.w}×${minus.h}、＋ ${plus.w}×${plus.h}）`,
  );
}

if (sceneDoc) {
  const label = rel(SCENE_PATH);
  const canvasId = findChildByName(sceneDoc, 1, 'Canvas');
  if (canvasId !== null) {
    expectNode(sceneDoc, 1, label, ['Canvas'], { w: 1280, h: 720, x: 640, y: 360 });
    const ui = sceneDoc[componentOfType(sceneDoc, canvasId, 'cc.UITransform')];
    check(ui && ui._contentSize.width === 1280 && ui._contentSize.height === 720, `${label} Canvas 應為 1280×720`);
    const canvasCompId = componentOfType(sceneDoc, canvasId, 'cc.Canvas');
    const canvasComp = canvasCompId !== null ? sceneDoc[canvasCompId] : null;
    check(!!canvasComp, `${label} Canvas 缺少 cc.Canvas`);
    if (canvasComp && canvasComp._cameraComponent) {
      const camComp = sceneDoc[canvasComp._cameraComponent.__id__];
      check(camComp && camComp.__type__ === 'cc.Camera', `${label} Canvas._cameraComponent 應指向 cc.Camera`);
      check(camComp && camComp.node && sceneDoc[camComp.node.__id__]._name === 'Camera', `${label} Canvas 相機應在 Camera 子節點`);
    } else {
      fail(`${label} Canvas._cameraComponent 為空`);
    }
    expectNode(sceneDoc, 1, label, ['Canvas', 'Background'], { w: 1280, h: 720, x: 0, y: 0, active: true });
    expectNode(sceneDoc, 1, label, ['Canvas', 'TopBar'], { w: 1280, h: 76, x: 0, y: 322, active: true });
    expectNode(sceneDoc, 1, label, ['Canvas', 'ReelFrame'], { w: 818, h: 502, x: -142, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'ReelView'], { w: 782, h: 466, x: -142, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'ReelView', 'ColumnsRoot'], { w: 782, h: 466, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'LineWinLabel'], { w: 700, h: 20, x: -142, y: -245, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar'], { w: 260, h: 502, x: 486, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar', 'FreeGamePanel'], { w: 260, h: 244, x: 0, y: 129, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar', 'BetInfoCard'], { w: 260, h: 220, x: 0, y: -112 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'SkipCatcher'], { w: 1280, h: 720, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'ControlBar'], { w: 1280, h: 104, x: 0, y: -308, active: true });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Toast'], { w: 520, h: 64, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'HelpOverlay'], { w: 1280, h: 720, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'BannerOverlay'], { w: 1280, h: 720, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'BannerOverlay', 'Mask'], { w: 1280, h: 720, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'BannerOverlay', 'Title'], { w: 1000, h: 70, x: 0, y: 80 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'BannerOverlay', 'Amount'], { w: 1000, h: 70, x: 0, y: -10 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'BannerOverlay', 'Hint'], { w: 800, h: 30, x: 0, y: -100 });
    // 免費遊戲報獎畫面（初始隱藏；靜態版面以盤面框中央 -142,17 對齊，執行時再由 reelView 動態換算）
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro'], { w: 1280, h: 720, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Dim'], { w: 1280, h: 720, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card'], { w: 560, h: 380, x: -142, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'Bg'], { w: 560, h: 380, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'Border'], { w: 560, h: 380, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'LeftLine'], { w: 110, h: 8, x: -340, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'RightLine'], { w: 110, h: 8, x: 340, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'PayoutPill'], { w: 300, h: 44, x: 0, y: -80, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'Card', 'HintPill'], { w: 300, h: 36, x: 0, y: -128 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameIntro', 'RetriggerBanner'], { w: 420, h: 64, x: -142, y: 17, active: false });
    // 免費遊戲結束結算卡（預設隱藏；與報獎互斥；沿用既有 fg_* 資產與排序 order）
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd'], { w: 1280, h: 720, x: 0, y: 0, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Dim'], { w: 1280, h: 720, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'StarDisc'], { w: 420, h: 420, x: -142, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card'], { w: 560, h: 380, x: -142, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'Bg'], { w: 560, h: 380, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'Border'], { w: 560, h: 380, x: 0, y: 0 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'Eyebrow'], { w: 360, h: 18, x: 0, y: 93 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'Title'], { w: 360, h: 40, x: 0, y: 46 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'AmountNumber'], { w: 440, h: 56, x: 0, y: -20 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'StatsText'], { w: 440, h: 22, x: 0, y: -57, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'HintPill'], { w: 300, h: 36, x: 0, y: -84 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'FreeGameEnd', 'Card', 'Sweep'], { w: 56, h: 280, x: 0, y: 0, active: false });
  }
}

// ── 7. @property 指派驗證（自訂腳本元件）──────────────────
const PREFAB_REFS = {};
for (const name of PREFAB_NAMES) {
  const metaPath = join(PREFAB_DIR, `${name}.prefab.meta`);
  if (existsSync(metaPath)) {
    PREFAB_REFS[name] = readJson(metaPath).uuid;
  }
}

const SYMBOL_IMAGES = {
  planet: 'symbol_planet',
  ship: 'symbol_ship',
  rover: 'symbol_rover',
  drill: 'symbol_drill',
  crystal: 'symbol_crystal',
  gold: 'symbol_gold',
  silver: 'symbol_silver',
  copper: 'symbol_copper',
  wild: 'symbol_wild',
  scatter: 'symbol_scatter',
  money: 'symbol_money',
};

const SCHEMAS = {
  Slot53App: {
    componentRefs: {
      topBar: 'TopBar',
      controlBar: 'ControlBar',
      reelView: 'ReelView',
      freeGamePanel: 'FreeGamePanel',
      helpOverlay: 'HelpOverlay',
      symbolLibrary: 'SymbolLibrary',
      freeGameIntro: 'FreeGameIntro',
      freeGameEnd: 'FreeGameEnd',
    },
    labelRefs: [
      'betInfoBetLabel',
      'betInfoLineBetLabel',
      'lineWinLabel',
      'toastLabel',
      'bannerTitle',
      'bannerAmount',
      'bannerHint',
    ],
    nodeRefs: {
      toastNode: 'Toast',
      bannerOverlay: 'BannerOverlay',
      skipCatcher: 'SkipCatcher',
    },
  },
  FreeGameEnd: {
    componentRefs: { reelView: 'ReelView' },
    labelRefs: ['amountLabel', 'statsLabel'],
    nodeRefs: {
      dimNode: 'Dim',
      starDiscNode: 'StarDisc',
      cardNode: 'Card',
      sweepNode: 'Sweep',
      eyebrowNode: 'Eyebrow',
      titleNode: 'Title',
      hintPill: 'HintPill',
    },
  },
  FreeGameIntro: {
    componentRefs: { reelView: 'ReelView', freeGamePanel: 'FreeGamePanel' },
    labelRefs: ['countLabel', 'payoutLabel', 'retriggerLabel'],
    nodeRefs: {
      dimNode: 'Dim',
      trailsRoot: 'Trails',
      starDiscNode: 'StarDisc',
      cardNode: 'Card',
      sweepNode: 'Sweep',
      stardustRoot: 'Stardust',
      goldDotsRoot: 'GoldDots',
      payoutPill: 'PayoutPill',
      hintPill: 'HintPill',
      retriggerBanner: 'RetriggerBanner',
    },
    spriteFrameRefs: {
      trailFrame: 'fg_star_trail',
      stardustFrame: 'fg_stardust',
      goldDotFrame: 'fg_gold_dot',
    },
  },
  SymbolLibrary: {
    spriteFrameRefs: Object.keys(SYMBOL_IMAGES),
  },
  ReelView: {
    prefabRefs: { symbolPrefab: 'Symbol' },
    nodeRefs: { columnsRoot: 'ColumnsRoot' },
    componentRefs: { symbolLibrary: 'SymbolLibrary' },
    spriteFrameRefs: {
      fxCurtainFrame: 'fx_curtain',
      fxWarmFlashFrame: 'fx_warm_flash',
      fxStreakFrame: 'fx_streak',
      fxRailCyanFrame: 'fx_rail_cyan',
      fxRailPurpleFrame: 'fx_rail_purple',
      fxArcFrame: 'fx_arc_line',
      fxCometCyanFrame: 'fx_comet_cyan',
      fxCometPurpleFrame: 'fx_comet_purple',
      fxPortFrame: 'fx_port',
      fxParticleCyanFrame: 'fx_particle_cyan',
      fxParticlePurpleFrame: 'fx_particle_purple',
    },
  },
  SymbolView: {
    componentRefs: { icon: 'cc.Sprite', amountLabel: 'cc.Label', specialLabel: 'cc.Label' },
    spriteFrameRefs: { rewardGlowFrame: 'fx_particle_cyan' },
  },
  TopBar: {
    labelRefs: ['balanceLabel', 'betLabel', 'winLabel'],
  },
  ControlBar: {
    buttonRefs: ['betMinusButton', 'betPlusButton', 'startButton', 'autoButton', 'speedButton', 'soundButton', 'helpButton'],
    labelRefs: ['betValueLabel', 'speedLabel', 'soundLabel', 'startLabel', 'autoLabel'],
  },
  FreeGamePanel: {
    labelRefs: ['remainingLabel', 'multiplierLabel', 'totalWinLabel', 'progressLabel'],
    nodeRefs: { progressFill: 'ProgressFill' },
  },
  HelpOverlay: {
    nodeRefs: {
      mask: 'Mask',
      lineContentRoot: 'LineContent',
      paytableContentRoot: 'PaytableContent',
      rulesContentRoot: 'RulesContent',
    },
    buttonRefs: ['closeButton'],
    fontRefs: { regularFont: 'Regular', boldFont: 'Bold' },
  },
};

const BASE_COMPONENT_KEYS = new Set(['__type__', '_name', '_objFlags', 'node', '_enabled', '__prefab', '_id']);

function expectedPropNames(schema) {
  const spriteFrameKeys = Array.isArray(schema.spriteFrameRefs)
    ? schema.spriteFrameRefs
    : Object.keys(schema.spriteFrameRefs || {});
  return [
    ...Object.keys(schema.componentRefs || {}),
    ...(schema.labelRefs || []),
    ...(schema.buttonRefs || []),
    ...Object.keys(schema.nodeRefs || {}),
    ...Object.keys(schema.prefabRefs || {}),
    ...spriteFrameKeys,
    ...Object.keys(schema.fontRefs || {}),
  ];
}

function checkScriptComponent(fileLabel, doc, compId) {
  const comp = doc[compId];
  const scriptName = scriptNameByType.get(comp.__type__);
  if (!check(!!scriptName, `${fileLabel}: 自訂元件 @${compId} __type__ 找不到對應腳本 (${comp.__type__})`)) {
    return;
  }
  const schema = SCHEMAS[scriptName];
  check(!!schema, `${fileLabel}: ${scriptName} 缺少驗證 schema`);
  if (!schema) {
    return;
  }
  const expected = expectedPropNames(schema);
  const actualExtra = Object.keys(comp).filter((key) => !BASE_COMPONENT_KEYS.has(key));
  for (const prop of expected) {
    customPropCount += 1;
    check(Object.prototype.hasOwnProperty.call(comp, prop) && comp[prop] !== null && comp[prop] !== undefined,
      `${fileLabel}: ${scriptName}.${prop} 未指派或為空`);
    const value = comp[prop];
    if (!value) {
      continue;
    }
    if (schema.componentRefs && schema.componentRefs[prop]) {
      const target = (value.__id__ !== undefined) ? doc[value.__id__] : null;
      const expectedType = schema.componentRefs[prop];
      const expectedTypeValue = expectedType.startsWith('cc.') ? expectedType : scriptTypes[expectedType];
      check(!!target && target.__type__ === expectedTypeValue,
        `${fileLabel}: ${scriptName}.${prop} 應參照 ${expectedType} 元件（實際 ${target ? target.__type__ : '無效'}）`);
    }
    if (schema.labelRefs && schema.labelRefs.includes(prop)) {
      const target = (value.__id__ !== undefined) ? doc[value.__id__] : null;
      check(!!target && target.__type__ === 'cc.Label', `${fileLabel}: ${scriptName}.${prop} 應參照 Label`);
    }
    if (schema.buttonRefs && schema.buttonRefs.includes(prop)) {
      const target = (value.__id__ !== undefined) ? doc[value.__id__] : null;
      check(!!target && target.__type__ === 'cc.Button', `${fileLabel}: ${scriptName}.${prop} 應參照 Button`);
    }
    if (schema.nodeRefs && schema.nodeRefs[prop]) {
      const target = (value.__id__ !== undefined) ? doc[value.__id__] : null;
      check(!!target && target.__type__ === 'cc.Node', `${fileLabel}: ${scriptName}.${prop} 應參照 Node`);
      if (target && target.__type__ === 'cc.Node') {
        check(target._name === schema.nodeRefs[prop], `${fileLabel}: ${scriptName}.${prop} 應指向節點 ${schema.nodeRefs[prop]}（實際 ${target._name}）`);
      }
    }
    if (schema.prefabRefs && schema.prefabRefs[prop]) {
      const resolved = value.__uuid__ ? resolveUuid(value.__uuid__) : null;
      const expectedUuid = PREFAB_REFS[schema.prefabRefs[prop]];
      check(!!resolved && resolved.entry.meta.importer === 'prefab', `${fileLabel}: ${scriptName}.${prop} 應參照 prefab 資產`);
      check(value.__uuid__ === expectedUuid, `${fileLabel}: ${scriptName}.${prop} 應參照 ${schema.prefabRefs[prop]}.prefab（uuid ${expectedUuid}）`);
    }
    const sfMap = schema.spriteFrameRefs;
    const sfExpected = Array.isArray(sfMap)
      ? (sfMap.includes(prop) ? SYMBOL_IMAGES[prop] : null)
      : (sfMap && sfMap[prop]);
    if (sfExpected) {
      const resolved = value.__uuid__ ? resolveUuid(value.__uuid__) : null;
      check(!!resolved && resolved.sub && resolved.sub.importer === 'sprite-frame', `${fileLabel}: ${scriptName}.${prop} 應參照 SpriteFrame`);
      if (resolved) {
        const metaName = resolved.entry.path.replace(/\\/g, '/').split('/').pop().replace(/\.png\.meta$/, '');
        check(metaName === sfExpected, `${fileLabel}: ${scriptName}.${prop} 應指向 ${sfExpected}（實際 ${metaName}）`);
      }
    }
    if (schema.fontRefs && schema.fontRefs[prop]) {
      const resolved = value.__uuid__ ? resolveUuid(value.__uuid__) : null;
      const expectedPath = `assets/fonts/NotoSansTC-${schema.fontRefs[prop]}.ttf.meta`;
      check(!!resolved && resolved.entry.meta.importer === 'ttf-font', `${fileLabel}: ${scriptName}.${prop} 應參照 ttf-font 字型資產`);
      if (resolved) {
        check(rel(resolved.entry.path) === expectedPath, `${fileLabel}: ${scriptName}.${prop} 應指向 ${expectedPath}（實際 ${rel(resolved.entry.path)}）`);
      }
    }
  }
  assertNoUnknownProps(fileLabel, scriptName, actualExtra, expected);
}

function assertNoUnknownProps(fileLabel, scriptName, actualExtra, expected) {
  const expectedSet = new Set(expected);
  const extra = actualExtra.filter((key) => !expectedSet.has(key));
  check(extra.length === 0, `${fileLabel}: ${scriptName} 有未預期的序列化屬性: ${extra.join(', ')}`);
  const missing = expected.filter((key) => !actualExtra.includes(key));
  check(missing.length === 0, `${fileLabel}: ${scriptName} 缺少屬性: ${missing.join(', ')}`);
}

const scriptCountsByFile = {};
for (const file of filesToCheck) {
  const doc = docs[file];
  if (!doc) {
    continue;
  }
  const counts = {};
  for (let i = 0; i < doc.length; i += 1) {
    const obj = doc[i];
    if (!obj || typeof obj.__type__ !== 'string') {
      continue;
    }
    if (scriptNameByType.has(obj.__type__)) {
      const scriptName = scriptNameByType.get(obj.__type__);
      counts[scriptName] = (counts[scriptName] || 0) + 1;
      checkScriptComponent(rel(file), doc, i);
    }
  }
  scriptCountsByFile[file] = counts;
}

// 每個檔案應包含的自訂腳本
const EXPECTED_SCRIPT_COUNTS = {
  [join(PREFAB_DIR, 'Symbol.prefab')]: { SymbolView: 1 },
  [join(PREFAB_DIR, 'TopBar.prefab')]: { TopBar: 1 },
  [join(PREFAB_DIR, 'ControlBar.prefab')]: { ControlBar: 1 },
  [join(PREFAB_DIR, 'FreeGamePanel.prefab')]: { FreeGamePanel: 1 },
  [join(PREFAB_DIR, 'HelpOverlay.prefab')]: { HelpOverlay: 1 },
  [SCENE_PATH]: {
    Slot53App: 1,
    SymbolLibrary: 1,
    ReelView: 1,
    TopBar: 1,
    ControlBar: 1,
    FreeGamePanel: 1,
    HelpOverlay: 1,
    FreeGameIntro: 1,
    FreeGameEnd: 1,
  },
};
for (const [file, expected] of Object.entries(EXPECTED_SCRIPT_COUNTS)) {
  const actual = scriptCountsByFile[file] || {};
  for (const [name, count] of Object.entries(expected)) {
    check(actual[name] === count, `${rel(file)} 應有 ${count} 個 ${name} 元件（實際 ${actual[name] || 0}）`);
  }
}

// ── 8. 空容器、隱藏節點、關鍵文字 ─────────────────────────
function childCountOf(doc, rootId, path) {
  const id = nodeAt(doc, rootId, path);
  return id === null ? -1 : nodeChildren(doc, id).length;
}

for (const [file, paths] of [
  [join(PREFAB_DIR, 'HelpOverlay.prefab'), [['Panel', 'LineContent'], ['Panel', 'PaytableContent'], ['Panel', 'RulesContent']]],
  [SCENE_PATH, [['HelpOverlay', 'Panel', 'LineContent'], ['HelpOverlay', 'Panel', 'PaytableContent'], ['HelpOverlay', 'Panel', 'RulesContent']]],
]) {
  const doc = docs[file];
  if (!doc) {
    continue;
  }
  const base = file === SCENE_PATH ? findChildByName(doc, 1, 'Canvas') : 1;
  if (base === null) {
    continue;
  }
  for (const path of paths) {
    check(childCountOf(doc, base, path) === 0, `${rel(file)} ${path.join('/')} 應為空容器（動態生成內容）`);
  }
}

function labelTextOf(doc, rootId, path) {
  const id = nodeAt(doc, rootId, path);
  if (id === null) {
    return null;
  }
  const compId = componentOfType(doc, id, 'cc.Label');
  return compId === null ? null : doc[compId]._string;
}

function checkLabelTexts(file, rootId, entries) {
  const doc = docs[file];
  if (!doc) {
    return;
  }
  for (const [path, expectedText] of entries) {
    const actual = labelTextOf(doc, rootId, path);
    check(actual === expectedText, `${rel(file)} ${path.join('/')} 文字應為「${expectedText}」（實際「${actual}」）`);
  }
}

for (const [file, rootId] of [[join(PREFAB_DIR, 'TopBar.prefab'), 1], [SCENE_PATH, getPath(sceneDoc || [], 1, ['Canvas', 'TopBar'])]]) {
  if (rootId === null || !Number.isInteger(rootId)) {
    continue;
  }
  checkLabelTexts(file, rootId, [
    [['Title'], '星礦工坊'],
    [['TitleEn'], 'Star Ore Workshop'],
    [['BalanceCard', 'Name'], '餘額'],
    [['BalanceCard', 'Value'], '100,000'],
    [['BetCard', 'Name'], '下注'],
    [['BetCard', 'Value'], '50'],
    [['WinCard', 'Name'], '贏分'],
    [['WinCard', 'Value'], '0'],
  ]);
  // 標題組垂直置中：Title + TitleEn（含間距）在 TopBar 高度內上下邊距相等（容差 1px）
  const doc = docs[file];
  const topBarNode = doc[rootId];
  const topBarUi = doc[componentOfType(doc, rootId, 'cc.UITransform')];
  const titleId = getPath(doc, rootId, ['Title']);
  const titleEnId = getPath(doc, rootId, ['TitleEn']);
  if (topBarUi && titleId !== null && titleEnId !== null) {
    const tag = `${rel(file)} 標題組垂直置中`;
    const topBarH = topBarUi._contentSize.height * topBarNode._lscale.y;
    const bounds = (nodeId) => {
      const node = doc[nodeId];
      const ui = doc[componentOfType(doc, nodeId, 'cc.UITransform')];
      const h = ui._contentSize.height * node._lscale.y;
      const anchorY = ui._anchorPoint.y;
      return { bottom: node._lpos.y - anchorY * h, top: node._lpos.y + (1 - anchorY) * h };
    };
    const titleBounds = bounds(titleId);
    const titleEnBounds = bounds(titleEnId);
    const groupTop = Math.max(titleBounds.top, titleEnBounds.top);
    const groupBottom = Math.min(titleBounds.bottom, titleEnBounds.bottom);
    const topMargin = topBarH / 2 - groupTop;
    const bottomMargin = groupBottom + topBarH / 2;
    check(
      Math.abs(topMargin - bottomMargin) <= 1,
      `${tag}: 上下邊距應相等（容差 1px；上 ${topMargin.toFixed(2)}、下 ${bottomMargin.toFixed(2)}，TopBar 高 ${topBarH}）`,
    );
    check(topMargin >= 0 && bottomMargin >= 0, `${tag}: 標題組不可超出 TopBar（上 ${topMargin.toFixed(2)}、下 ${bottomMargin.toFixed(2)}）`);
  }
}

for (const [file, rootId] of [[join(PREFAB_DIR, 'ControlBar.prefab'), 1], [SCENE_PATH, getPath(sceneDoc || [], 1, ['Canvas', 'ControlBar'])]]) {
  if (rootId === null || !Number.isInteger(rootId)) {
    continue;
  }
  checkLabelTexts(file, rootId, [
    [['BetPill', 'Caption'], '下注'],
    [['BetPill', 'Value'], '50'],
    [['BetMinus', 'Label'], '-'],
    [['BetPlus', 'Label'], '+'],
    [['StartButton', 'Label'], '開始'],
    [['AutoButton', 'Label'], '自動'],
    [['SpeedButton', 'Label'], '加速：一般'],
    [['SoundButton', 'Label'], '音效：開'],
    [['HelpButton', 'Label'], '說明'],
  ]);
}

for (const [file, rootId] of [[join(PREFAB_DIR, 'FreeGamePanel.prefab'), 1], [SCENE_PATH, getPath(sceneDoc || [], 1, ['Canvas', 'Sidebar', 'FreeGamePanel'])]]) {
  if (rootId === null || !Number.isInteger(rootId)) {
    continue;
  }
  checkLabelTexts(file, rootId, [
    [['Title'], '免費遊戲'],
    [['RemainingName'], '剩餘次數'],
    [['RemainingValue'], '0'],
    [['MultiplierName'], '倍率'],
    [['MultiplierValue'], '×1'],
    [['TotalWinName'], '累積贏分'],
    [['TotalWinValue'], '0'],
    [['ProgressLabel'], '收集進度 0 / 6'],
    [['Note'], '每收集 1 個星幣進度 +1，滿 6 升倍率（上限 ×10）'],
  ]);
}

for (const [file, rootId] of [[join(PREFAB_DIR, 'HelpOverlay.prefab'), 1], [SCENE_PATH, getPath(sceneDoc || [], 1, ['Canvas', 'HelpOverlay'])]]) {
  if (rootId === null || !Number.isInteger(rootId)) {
    continue;
  }
  checkLabelTexts(file, rootId, [
    [['Panel', 'Title'], '玩法說明'],
    [['Panel', 'CloseButton', 'Label'], '關閉'],
  ]);
}

if (sceneDoc) {
  checkLabelTexts(SCENE_PATH, getPath(sceneDoc, 1, ['Canvas', 'Sidebar', 'BetInfoCard']), [
    [['Title'], '下注資訊'],
    [['BetName'], '目前下注'],
    [['BetValue'], '-'],
    [['LineName'], '線注（每線）'],
    [['LineValue'], '-'],
    [['LinesName'], '賠付線'],
    [['LinesValue'], '10 條'],
    [['Note'], '線注 = 總下注 ÷ 10\n左起連續 3 個以上相同符號派彩'],
  ]);
  checkLabelTexts(SCENE_PATH, getPath(sceneDoc, 1, ['Canvas']), [
    [['LineWinLabel'], ''],
    [['Toast', 'Label'], ''],
    [['BannerOverlay', 'Title'], 'BIG WIN'],
    [['BannerOverlay', 'Amount'], '0'],
    [['BannerOverlay', 'Hint'], '點擊或按空白鍵跳過'],
  ]);
  checkLabelTexts(SCENE_PATH, getPath(sceneDoc, 1, ['Canvas', 'FreeGameIntro']), [
    [['Card', 'Eyebrow'], 'FREE GAMES'],
    [['Card', 'Title'], '免費遊戲'],
    [['Card', 'CountNumber'], '0'],
    [['Card', 'CountSuffix'], '次免費旋轉'],
    [['Card', 'RuleText'], '收集星幣升倍率（上限 ×10）'],
    [['Card', 'PayoutPill', 'Label'], '觸發派彩 +0'],
    [['Card', 'HintPill', 'Label'], '點擊畫面／空白鍵開始'],
    [['RetriggerBanner', 'Label'], '+0 次免費旋轉'],
  ]);
  checkLabelTexts(SCENE_PATH, getPath(sceneDoc, 1, ['Canvas', 'FreeGameEnd']), [
    [['Card', 'Eyebrow'], 'FREE GAMES COMPLETE'],
    [['Card', 'Title'], '免費遊戲結束'],
    [['Card', 'AmountNumber'], '0'],
    [['Card', 'StatsText'], '共0次旋轉｜最高×1'],
    [['Card', 'HintPill', 'Label'], '點擊畫面／空白鍵繼續'],
  ]);
}

// ── 10. 文字清晰化 / CacheMode / 字型 / 粗體 / 溢出 / Sorting2D / 圖集 ──
const FONT_UUIDS = {};
for (const style of ['Regular', 'Bold']) {
  const metaPath = join(ASSETS, 'fonts', `NotoSansTC-${style}.ttf.meta`);
  if (check(existsSync(metaPath), `缺少字型 meta: ${rel(metaPath)}`)) {
    const meta = readJson(metaPath);
    check(meta.importer === 'ttf-font', `${rel(metaPath)} importer 應為 ttf-font`);
    FONT_UUIDS[style] = meta.uuid;
  }
  const fontPath = join(ASSETS, 'fonts', `NotoSansTC-${style}.ttf`);
  check(existsSync(fontPath), `缺少字型檔: ${rel(fontPath)}`);
  if (existsSync(fontPath)) {
    const size = statSync(fontPath).size;
    check(size > 10000 && size < 600 * 1024, `${rel(fontPath)} 應為子集字型（目前 ${size} bytes）`);
  }
}
check(existsSync(join(ROOT, 'docs', 'licenses', 'OFL-NotoSansTC.txt')), '缺少 OFL 授權檔 docs/licenses/OFL-NotoSansTC.txt');

const labelSpec = (fontSize, lineHeight, w, h, bold) => ({ fontSize, lineHeight, w, h, bold });

const PREFAB_LABEL_SPECS = {
  Symbol: {
    AmountLabel: labelSpec(30, 34, 120, 34, true),
    SpecialLabel: labelSpec(15, 20, 120, 22, true),
  },
  TopBar: {
    Title: labelSpec(30, 38, 230, 40, true),
    TitleEn: labelSpec(15, 16, 230, 18, false),
    'BalanceCard/Name': labelSpec(15, 20, 100, 24, false),
    'BalanceCard/Value': labelSpec(30, 34, 160, 36, true),
    'BetCard/Name': labelSpec(15, 20, 100, 24, false),
    'BetCard/Value': labelSpec(30, 34, 160, 36, true),
    'WinCard/Name': labelSpec(15, 20, 100, 24, false),
    'WinCard/Value': labelSpec(30, 34, 160, 36, true),
  },
  ControlBar: {
    'BetPill/Caption': labelSpec(15, 16, 100, 16, false),
    'BetPill/Value': labelSpec(24, 28, 106, 28, true),
    'BetMinus/Label': labelSpec(30, 34, 52, 52, true),
    'BetPlus/Label': labelSpec(30, 34, 52, 52, true),
    'StartButton/Label': labelSpec(30, 34, 170, 56, true),
    'AutoButton/Label': labelSpec(24, 26, 88, 52, true),
    'SpeedButton/Label': labelSpec(20, 24, 114, 52, true),
    'SoundButton/Label': labelSpec(20, 24, 114, 52, true),
    'HelpButton/Label': labelSpec(24, 26, 84, 52, true),
  },
  FreeGamePanel: {
    Title: labelSpec(20, 26, 224, 28, true),
    RemainingName: labelSpec(15, 20, 120, 24, false),
    RemainingValue: labelSpec(20, 24, 90, 26, true),
    MultiplierName: labelSpec(15, 20, 120, 24, false),
    MultiplierValue: labelSpec(20, 24, 90, 26, true),
    TotalWinName: labelSpec(15, 20, 120, 24, false),
    TotalWinValue: labelSpec(20, 24, 90, 26, true),
    ProgressLabel: labelSpec(15, 18, 224, 20, false),
    Note: labelSpec(13, 17, 224, 36, false),
  },
  HelpOverlay: {
    'Panel/Title': labelSpec(30, 34, 400, 38, true),
    'Panel/CloseButton/Label': labelSpec(20, 24, 100, 32, true),
  },
};

const SCENE_EXTRA_LABEL_SPECS = {
  'Sidebar/BetInfoCard/Title': labelSpec(20, 26, 220, 28, true),
  'Sidebar/BetInfoCard/BetName': labelSpec(15, 20, 120, 24, false),
  'Sidebar/BetInfoCard/BetValue': labelSpec(20, 24, 90, 26, true),
  'Sidebar/BetInfoCard/LineName': labelSpec(15, 20, 120, 24, false),
  'Sidebar/BetInfoCard/LineValue': labelSpec(20, 24, 90, 26, true),
  'Sidebar/BetInfoCard/LinesName': labelSpec(15, 20, 120, 24, false),
  'Sidebar/BetInfoCard/LinesValue': labelSpec(20, 24, 90, 26, true),
  'Sidebar/BetInfoCard/Note': labelSpec(13, 17, 220, 38, false),
  LineWinLabel: labelSpec(16, 20, 700, 20, true),
  'Toast/Label': labelSpec(24, 28, 480, 40, true),
  'BannerOverlay/Title': labelSpec(30, 38, 1000, 70, true),
  'BannerOverlay/Amount': labelSpec(30, 38, 1000, 70, true),
  'BannerOverlay/Hint': labelSpec(15, 20, 800, 30, false),
  'FreeGameIntro/Card/Eyebrow': labelSpec(13, 16, 360, 18, false),
  'FreeGameIntro/Card/Title': labelSpec(30, 36, 360, 40, true),
  'FreeGameIntro/Card/CountNumber': labelSpec(45, 52, 140, 56, true),
  'FreeGameIntro/Card/CountSuffix': labelSpec(15, 20, 170, 22, false),
  'FreeGameIntro/Card/RuleText': labelSpec(15, 20, 440, 24, false),
  'FreeGameIntro/Card/PayoutPill/Label': labelSpec(20, 24, 270, 30, true),
  'FreeGameIntro/Card/HintPill/Label': labelSpec(15, 20, 270, 24, false),
  'FreeGameIntro/RetriggerBanner/Label': labelSpec(24, 30, 380, 36, true),
  'FreeGameEnd/Card/Eyebrow': labelSpec(13, 16, 360, 18, false),
  'FreeGameEnd/Card/Title': labelSpec(30, 36, 360, 40, true),
  'FreeGameEnd/Card/AmountNumber': labelSpec(45, 52, 440, 56, true),
  'FreeGameEnd/Card/StatsText': labelSpec(15, 20, 440, 22, false),
  'FreeGameEnd/Card/HintPill/Label': labelSpec(15, 20, 270, 24, false),
};

// ── 免費遊戲報獎卡版面幾何驗證（節點框套 scale/anchor、字寬估算、列不重疊）──
// 字寬估算規則：CJK／全形標點＝1em；ASCII 英數＝0.56em；空格與逗號／句點＝0.3em；+／-＝0.6em；其他＝0.5em
function estimateTextWidth(text, fontSize) {
  let width = 0;
  for (const ch of text) {
    if (/[\u2E80-\u9FFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch)) {
      width += fontSize;
    } else if (/[0-9A-Za-z]/.test(ch)) {
      width += fontSize * 0.56;
    } else if (ch === ' ' || ch === ',' || ch === '.') {
      width += fontSize * 0.3;
    } else if (ch === '+' || ch === '-') {
      width += fontSize * 0.6;
    } else {
      width += fontSize * 0.5;
    }
  }
  return width;
}

if (sceneDoc) {
  const canvasId = findChildByName(sceneDoc, 1, 'Canvas');
  const fgRootId = canvasId !== null ? getPath(sceneDoc, canvasId, ['FreeGameIntro']) : null;
  const cardId = fgRootId !== null ? getPath(sceneDoc, fgRootId, ['Card']) : null;
  if (cardId !== null) {
    const cardRect = nodeVisualRect(sceneDoc, cardId);
    const tag = '報獎卡版面';
    check(
      cardRect.w === 560 && cardRect.h === 380,
      `${tag}: 卡片需為 560×380（實際 ${cardRect.w}×${cardRect.h}）`,
    );
    // 9-slice 不變形：Bg／Border 為 SLICED + CUSTOM，卡片尺寸大於 2×border（32）留出可拉伸中段
    for (const [name, frameName] of [
      ['Bg', 'fg_card_bg'],
      ['Border', 'fg_card_border'],
    ]) {
      const id = getPath(sceneDoc, cardId, [name]);
      const comp = id !== null ? sceneDoc[componentOfType(sceneDoc, id, 'cc.Sprite')] : null;
      const border = EXPECTED_BORDERS[frameName];
      check(
        !!comp && comp._type === 1 && comp._sizeMode === 0 && cardRect.w > border * 2 && cardRect.h > border * 2,
        `${tag}: ${name}（${frameName}）需 SLICED／CUSTOM 9-slice 且加高後尺寸大於 2×border=${border * 2}（不變形）`,
      );
    }
    // 內區：扣除金邊與飾角（card 邊內縮 40）→ ±240×±150
    const INNER_INSET = 40;
    const innerHalfW = cardRect.w / 2 - INNER_INSET;
    const innerHalfH = cardRect.h / 2 - INNER_INSET;
    check(
      innerHalfW === 240 && innerHalfH === 150,
      `${tag}: 卡內緣矩形需為 ±240×±150（實際 ±${innerHalfW}×±${innerHalfH}）`,
    );
    // 飾角不得與內區重疊（飾角在卡內縮 18、36×36；其內邊界距內區還留 4px）
    for (const [name, sx, sy] of [
      ['CornerTL', -1, 1],
      ['CornerTR', 1, 1],
      ['CornerBL', -1, -1],
      ['CornerBR', 1, -1],
    ]) {
      const id = getPath(sceneDoc, cardId, [name]);
      const rect = id !== null ? nodeVisualRect(sceneDoc, id) : null;
      if (!rect) {
        check(false, `${tag}: 缺少飾角 ${name}`);
        continue;
      }
      const innerEdgeX = sx > 0 ? rect.left : -rect.right;
      const innerEdgeY = sy > 0 ? rect.bottom : -rect.top;
      check(
        innerEdgeX > innerHalfW && innerEdgeY > innerHalfH,
        `${tag}: 飾角 ${name} 不得侵入內區（飾角內緣 ${innerEdgeX.toFixed(1)}×${innerEdgeY.toFixed(1)}，內區 ${innerHalfW}×${innerHalfH}）`,
      );
    }
    const rowNames = ['Eyebrow', 'Title', 'CountNumber', 'CountSuffix', 'RuleText', 'PayoutPill', 'HintPill'];
    const rows = rowNames.map((name) => {
      const id = getPath(sceneDoc, cardId, [name]);
      return { name, id, rect: id !== null ? nodeVisualRect(sceneDoc, id) : null };
    });
    for (const row of rows) {
      if (!row.rect) {
        check(false, `${tag}: 缺少垂直列 ${row.name}`);
        continue;
      }
      const r = row.rect;
      check(
        r.left >= -innerHalfW - 0.01 && r.right <= innerHalfW + 0.01 && r.bottom >= -innerHalfH - 0.01 && r.top <= innerHalfH + 0.01,
        `${tag}: ${row.name} 超出卡內緣矩形 ±${innerHalfW}×±${innerHalfH}（實際 x[${r.left.toFixed(1)},${r.right.toFixed(1)}] y[${r.bottom.toFixed(1)},${r.top.toFixed(1)}]）`,
      );
      const centerX = (r.left + r.right) / 2;
      check(
        Math.abs(centerX) <= 2,
        `${tag}: ${row.name} 水平置中偏差需 ≤2（實際中心 x=${centerX.toFixed(2)}）`,
      );
    }
    if (rows.every((row) => row.rect)) {
      // 相鄰逐對與任兩列皆不可垂直重疊（順序：FREE GAMES→免費遊戲→數字→次免費旋轉→收集星幣升倍率→兩膠囊）
      for (let i = 0; i < rows.length; i += 1) {
        for (let j = i + 1; j < rows.length; j += 1) {
          check(
            rows[i].rect.bottom >= rows[j].rect.top - 0.001,
            `${tag}: 垂直列重疊 ${rows[i].name}（bottom ${rows[i].rect.bottom.toFixed(1)}）與 ${rows[j].name}（top ${rows[j].rect.top.toFixed(1)}）`,
          );
        }
      }
      const numRow = rows.find((r) => r.name === 'CountNumber').rect;
      const suffixRow = rows.find((r) => r.name === 'CountSuffix').rect;
      check(
        numRow.top > suffixRow.top && numRow.bottom > suffixRow.bottom,
        `${tag}: 次數數字需在「次免費旋轉」上方`,
      );
      const groupCenter = ((numRow.left + numRow.right) / 2 + (suffixRow.left + suffixRow.right) / 2) / 2;
      check(Math.abs(groupCenter) <= 2, `${tag}: 次數組需對齊卡片水平中軸（整組中心 x=${groupCenter.toFixed(2)}）`);
      const hintRow = rows[rows.length - 1].rect;
      const bottomMargin = hintRow.bottom + innerHalfH;
      check(
        bottomMargin >= 4 - 0.001,
        `${tag}: 兩膠囊下方需留白（下緣距內區底 ${bottomMargin.toFixed(1)}px，需 ≥4）`,
      );
      // 派彩膠囊隱藏時下方版面正常：HintPill 不依附 PayoutPill，仍位於內區且下緣留白
      const hintId = getPath(sceneDoc, cardId, ['HintPill']);
      const payoutId = getPath(sceneDoc, cardId, ['PayoutPill']);
      const hintParentId = hintId !== null ? sceneDoc[hintId]._parent.__id__ : null;
      const payoutParentId = payoutId !== null ? sceneDoc[payoutId]._parent.__id__ : null;
      check(
        hintParentId === cardId && payoutParentId === cardId && hintId !== payoutId,
        `${tag}: HintPill 需獨立於 PayoutPill（派彩隱藏時下方版面不變）`,
      );
      check(sceneDoc[payoutId]._active === false, `${tag}: PayoutPill 預設需隱藏`);
    }
    // 字寬估算：次數（12／15）與長派彩字串不可溢出
    const labelInfo = (path) => {
      const id = getPath(sceneDoc, cardId, path);
      const comp = id !== null ? sceneDoc[componentOfType(sceneDoc, id, 'cc.Label')] : null;
      return { comp, rect: id !== null ? nodeVisualRect(sceneDoc, id) : null };
    };
    const numberInfo = labelInfo(['CountNumber']);
    if (numberInfo.comp && numberInfo.rect) {
      const logicalFont = numberInfo.comp._fontSize / 2;
      for (const sample of ['12', '15']) {
        const est = estimateTextWidth(sample, logicalFont);
        check(
          est <= numberInfo.rect.w + 0.001,
          `${tag}: 次數「${sample}」估算寬 ${est.toFixed(1)} 超出數字框可視寬 ${numberInfo.rect.w}（字級 ${logicalFont}）`,
        );
      }
      const groupInner = Math.max(
        Math.abs(numberInfo.rect.left),
        Math.abs(numberInfo.rect.right),
      );
      check(groupInner <= innerHalfW, `${tag}: 數字框需在卡內緣矩形內`);
    }
    const suffixInfo = labelInfo(['CountSuffix']);
    if (suffixInfo.comp && suffixInfo.rect) {
      const est = estimateTextWidth(suffixInfo.comp._string, suffixInfo.comp._fontSize / 2);
      check(
        est <= suffixInfo.rect.w + 0.001,
        `${tag}: 「${suffixInfo.comp._string}」估算寬 ${est.toFixed(1)} 超出可視寬 ${suffixInfo.rect.w}`,
      );
    }
    const payoutLabelInfo = labelInfo(['PayoutPill', 'Label']);
    const payoutPillRect = rows.find((r) => r.name === 'PayoutPill').rect;
    if (payoutLabelInfo.comp && payoutLabelInfo.rect && payoutPillRect) {
      const sample = '觸發派彩 +100,000';
      const est = estimateTextWidth(sample, payoutLabelInfo.comp._fontSize / 2);
      check(
        est <= payoutLabelInfo.rect.w + 0.001,
        `${tag}: 派彩「${sample}」估算寬 ${est.toFixed(1)} 超出 Label 可視寬 ${payoutLabelInfo.rect.w}`,
      );
      // Label 的框相對 PayoutPill；以 label 局部框比對膠囊尺寸（含 scale/anchor）
      const l = payoutLabelInfo.rect;
      check(
        l.left >= -payoutPillRect.w / 2 && l.right <= payoutPillRect.w / 2 && l.bottom >= -payoutPillRect.h / 2 && l.top <= payoutPillRect.h / 2,
        `${tag}: 派彩 Label 需在膠囊內（label ${l.left.toFixed(1)}..${l.right.toFixed(1)}、pill ±${payoutPillRect.w / 2}）`,
      );
      check(
        Math.abs((l.left + l.right) / 2) <= 2,
        `${tag}: 派彩 Label 需水平置中（中心 x=${((l.left + l.right) / 2).toFixed(2)}）`,
      );
      check(
        est <= payoutPillRect.w - 20 + 0.001,
        `${tag}: 長派彩字串估算寬 ${est.toFixed(1)} 需在膠囊 ${payoutPillRect.w} 內且留邊距 20`,
      );
    }
    const hintLabelInfo = labelInfo(['HintPill', 'Label']);
    const hintPillRect = rows.find((r) => r.name === 'HintPill').rect;
    if (hintLabelInfo.comp && hintLabelInfo.rect && hintPillRect) {
      const est = estimateTextWidth(hintLabelInfo.comp._string, hintLabelInfo.comp._fontSize / 2);
      check(
        est <= hintLabelInfo.rect.w + 0.001 && est <= hintPillRect.w - 20 + 0.001,
        `${tag}: 提示文字「${hintLabelInfo.comp._string}」估算寬 ${est.toFixed(1)} 需在膠囊內`,
      );
      const l = hintLabelInfo.rect;
      check(
        l.left >= -hintPillRect.w / 2 && l.right <= hintPillRect.w / 2 && Math.abs((l.left + l.right) / 2) <= 2,
        `${tag}: 提示 Label 需水平置中且不超出膠囊`,
      );
    }
    // 卡片上下不超出盤面金框
    const frameId = canvasId !== null ? getPath(sceneDoc, canvasId, ['ReelFrame']) : null;
    const frameRect = frameId !== null ? nodeVisualRect(sceneDoc, frameId) : null;
    if (frameRect) {
      check(
        cardRect.top <= frameRect.top && cardRect.bottom >= frameRect.bottom && cardRect.left >= frameRect.left && cardRect.right <= frameRect.right,
        `${tag}: 卡片不得超出盤面金框（card y[${cardRect.bottom},${cardRect.top}] x[${cardRect.left},${cardRect.right}]，frame y[${frameRect.bottom},${frameRect.top}] x[${frameRect.left},${frameRect.right}]）`,
      );
    }
    // 金線垂直置中、不侵右側面板
    const sidebarId = canvasId !== null ? getPath(sceneDoc, canvasId, ['Sidebar']) : null;
    const panelId = sidebarId !== null ? getPath(sceneDoc, sidebarId, ['FreeGamePanel']) : null;
    const panelLocalRect = panelId !== null ? nodeVisualRect(sceneDoc, panelId) : null;
    const sidebarNode = sidebarId !== null ? sceneDoc[sidebarId] : null;
    const panelLeft = panelLocalRect && sidebarNode ? sidebarNode._lpos.x + panelLocalRect.left : null;
    const cardNode = sceneDoc[cardId];
    for (const name of ['LeftLine', 'RightLine']) {
      const id = getPath(sceneDoc, cardId, [name]);
      const rect = id !== null ? nodeVisualRect(sceneDoc, id) : null;
      if (!rect) {
        check(false, `${tag}: 缺少金線 ${name}`);
        continue;
      }
      const lineCenterY = (rect.top + rect.bottom) / 2;
      check(
        Math.abs(lineCenterY) <= 0.01,
        `${tag}: ${name} 需垂直置中對齊卡片中心（local y=${lineCenterY}）`,
      );
      const canvasLeft = cardNode._lpos.x + rect.left;
      const canvasRight = cardNode._lpos.x + rect.right;
      check(
        canvasLeft >= frameRect.left && canvasRight <= frameRect.right,
        `${tag}: ${name} 不得超出盤面框寬（x ${canvasLeft.toFixed(1)}..${canvasRight.toFixed(1)}，frame ±${frameRect.w / 2}）`,
      );
      if (name === 'RightLine') {
        if (panelLeft !== null) {
          check(
            canvasRight <= panelLeft,
            `${tag}: RightLine 不得侵入右側面板（右緣 ${canvasRight.toFixed(1)}，面板左緣 ${panelLeft.toFixed(1)}）`,
          );
        }
        // 垂直置中：金線中心 y 與卡片中心 y 相同（local y=0 加卡片 y）
        const lineCanvasCenterY = cardNode._lpos.y + lineCenterY;
        check(
          Math.abs(lineCanvasCenterY - cardNode._lpos.y) <= 0.01 &&
            Math.abs(lineCanvasCenterY - frameRect.bottom - frameRect.h / 2) <= 0.01,
          `${tag}: 金線垂直中心需與卡片中心一致`,
        );
      }
    }
    // 星盤對齊卡片中心
    const discId = fgRootId !== null ? getPath(sceneDoc, fgRootId, ['StarDisc']) : null;
    if (discId !== null) {
      const discNode = sceneDoc[discId];
      check(
        discNode._lpos.x === cardNode._lpos.x && discNode._lpos.y === cardNode._lpos.y,
        `${tag}: 星盤需對齊卡片中心（disc ${discNode._lpos.x},${discNode._lpos.y} vs card ${cardNode._lpos.x},${cardNode._lpos.y}）`,
      );
    }
    // 再觸發橫幅獨立於卡片／派彩膠囊、對齊盤面中央
    const retriggerId = fgRootId !== null ? getPath(sceneDoc, fgRootId, ['RetriggerBanner']) : null;
    if (retriggerId !== null) {
      const retriggerNode = sceneDoc[retriggerId];
      const retriggerParent = retriggerNode._parent ? retriggerNode._parent.__id__ : null;
      check(
        retriggerParent === fgRootId &&
          retriggerNode._lpos.x === cardNode._lpos.x &&
          retriggerNode._lpos.y === cardNode._lpos.y,
        `${tag}: 再觸發橫幅需獨立於卡片／派彩膠囊並對齊盤面中央`,
      );
    }
  }
}

// ── 免費遊戲結束結算卡版面幾何、既有資產／排序沿用驗證 ─────
if (sceneDoc) {
  const canvasIdEnd = findChildByName(sceneDoc, 1, 'Canvas');
  const endRootId = canvasIdEnd !== null ? getPath(sceneDoc, canvasIdEnd, ['FreeGameEnd']) : null;
  const endCardId = endRootId !== null ? getPath(sceneDoc, endRootId, ['Card']) : null;
  if (endRootId !== null && endCardId !== null) {
    const tag = '結算卡';
    const cardRect = nodeVisualRect(sceneDoc, endCardId);
    check(cardRect.w === 560 && cardRect.h === 380, `${tag}: 卡片需沿用報獎卡 560×380（實際 ${cardRect.w}×${cardRect.h}）`);
    for (const [name, frameName] of [
      ['Bg', 'fg_card_bg'],
      ['Border', 'fg_card_border'],
    ]) {
      const id = getPath(sceneDoc, endCardId, [name]);
      const comp = id !== null ? sceneDoc[componentOfType(sceneDoc, id, 'cc.Sprite')] : null;
      const border = EXPECTED_BORDERS[frameName];
      check(
        !!comp && comp._type === 1 && comp._sizeMode === 0 && cardRect.w > border * 2 && cardRect.h > border * 2,
        `${tag}: ${name} 需沿用 ${frameName} 9-slice（SLICED/CUSTOM）且不變形`,
      );
    }
    const innerHalfW = cardRect.w / 2 - 40;
    const innerHalfH = cardRect.h / 2 - 40;
    check(innerHalfW === 240 && innerHalfH === 150, `${tag}: 內區需為 ±240×±150`);
    const rowSpecs = [
      ['Eyebrow', 93],
      ['Title', 46],
      ['AmountNumber', -20],
      ['StatsText', -57],
      ['HintPill', -84],
    ];
    const allRows = rowSpecs.map(([name, expectedY]) => {
      const id = getPath(sceneDoc, endCardId, [name]);
      const node = id !== null ? sceneDoc[id] : null;
      return { name, expectedY, id, node, rect: id !== null ? nodeVisualRect(sceneDoc, id) : null };
    });
    for (const row of allRows) {
      if (!check(!!row.rect, `${tag}: 缺少列 ${row.name}`)) {
        continue;
      }
      check(row.node._lpos.y === row.expectedY, `${tag}: ${row.name} y 應為 ${row.expectedY}（實際 ${row.node._lpos.y}）`);
      const r = row.rect;
      check(
        r.left >= -innerHalfW - 0.01 && r.right <= innerHalfW + 0.01 && r.bottom >= -innerHalfH - 0.01 && r.top <= innerHalfH + 0.01,
        `${tag}: ${row.name} 需收在內區 ±${innerHalfW}×±${innerHalfH}（實際 x[${r.left.toFixed(1)},${r.right.toFixed(1)}] y[${r.bottom.toFixed(1)},${r.top.toFixed(1)}]）`,
      );
      const centerX = (r.left + r.right) / 2;
      check(Math.abs(centerX) <= 2, `${tag}: ${row.name} 水平置中偏差需 ≤2（實際 ${centerX.toFixed(2)}）`);
    }
    const visibleRows = allRows.filter((r) => r.name !== 'StatsText');
    for (let i = 0; i < visibleRows.length; i += 1) {
      for (let j = i + 1; j < visibleRows.length; j += 1) {
        const a = visibleRows[i];
        const b = visibleRows[j];
        if (!a.rect || !b.rect) {
          continue;
        }
        check(
          a.rect.bottom >= b.rect.top - 0.001,
          `${tag}: 垂直列重疊 ${a.name}（bottom ${a.rect.bottom.toFixed(1)}）與 ${b.name}（top ${b.rect.top.toFixed(1)}）`,
        );
      }
    }
    const statsNode = sceneDoc[allRows.find((r) => r.name === 'StatsText').id];
    check(statsNode._active === false, `${tag}: StatsText 後端缺欄位時預設整列隱藏`);
    const eyebrowRect = allRows.find((r) => r.name === 'Eyebrow').rect;
    const hintRect = allRows.find((r) => r.name === 'HintPill').rect;
    check(
      Math.abs(eyebrowRect.top + hintRect.bottom) <= 0.01,
      `${tag}: 列版面需垂直置中不留空洞（top ${eyebrowRect.top} + bottom ${hintRect.bottom} = 0）`,
    );
    const amountInfo = (() => {
      const id = getPath(sceneDoc, endCardId, ['AmountNumber']);
      const comp = id !== null ? sceneDoc[componentOfType(sceneDoc, id, 'cc.Label')] : null;
      return { comp, rect: id !== null ? nodeVisualRect(sceneDoc, id) : null };
    })();
    if (amountInfo.comp && amountInfo.rect) {
      const logicalFont = amountInfo.comp._fontSize / 2;
      check(logicalFont === 45, `${tag}: 總贏分數字字級需約內文 3 倍（45，實際 ${logicalFont}）`);
      const sample = '1,234,567';
      const est = estimateTextWidth(sample, logicalFont);
      check(
        est <= amountInfo.rect.w + 0.001 && est <= innerHalfW * 2 - 40 + 0.001,
        `${tag}: 總贏分「${sample}」估算寬 ${est.toFixed(1)} 需在 Label ${amountInfo.rect.w} 與內區可用寬 ${innerHalfW * 2 - 40} 內`,
      );
      check(
        !amountInfo.comp._string.startsWith('+') && amountInfo.comp._string === '0',
        `${tag}: 總贏分不加 + 號、0 直接顯示 0（實際「${amountInfo.comp._string}」）`,
      );
      const outline = amountInfo.comp._enableOutline === true && amountInfo.comp._outlineColor;
      check(
        outline &&
          amountInfo.comp._outlineColor.r === 222 &&
          amountInfo.comp._outlineColor.g === 185 &&
          amountInfo.comp._outlineColor.b === 105,
        `${tag}: 總贏分需亮白配暖金外暈（outline #DEB969）`,
      );
    }
    const statsInfo = (() => {
      const id = getPath(sceneDoc, endCardId, ['StatsText']);
      const comp = id !== null ? sceneDoc[componentOfType(sceneDoc, id, 'cc.Label')] : null;
      return { comp, rect: id !== null ? nodeVisualRect(sceneDoc, id) : null };
    })();
    if (statsInfo.comp && statsInfo.rect) {
      check(
        statsInfo.comp._string.includes('共') &&
          statsInfo.comp._string.includes('次旋轉｜最高×'),
        `${tag}: 統計列格式需為「共N次旋轉｜最高×M」（實際「${statsInfo.comp._string}」）`,
      );
      const est = estimateTextWidth('共15次旋轉｜最高×10', statsInfo.comp._fontSize / 2);
      check(est <= statsInfo.rect.w + 0.001, `${tag}: 統計列估算寬 ${est.toFixed(1)} 需在 Label 寬 ${statsInfo.rect.w} 內`);
      check(
        statsInfo.rect.w <= innerHalfW * 2,
        `${tag}: 統計列寬需在內區寬度內`,
      );
    }
    const hintLabelId = getPath(sceneDoc, endCardId, ['HintPill', 'Label']);
    const hintLabel = hintLabelId !== null ? sceneDoc[componentOfType(sceneDoc, hintLabelId, 'cc.Label')] : null;
    const hintPillRect = allRows.find((r) => r.name === 'HintPill').rect;
    if (hintLabel && hintLabelId !== null) {
      const est = estimateTextWidth(hintLabel._string, hintLabel._fontSize / 2);
      const lr = nodeVisualRect(sceneDoc, hintLabelId);
      check(
        est <= lr.w + 0.001 && est <= hintPillRect.w - 20 + 0.001 && Math.abs((lr.left + lr.right) / 2) <= 2,
        `${tag}: 提示膠囊文字「${hintLabel._string}」估算寬 ${est.toFixed(1)} 需在膠囊內且置中`,
      );
      check(lr.left >= -hintPillRect.w / 2 && lr.right <= hintPillRect.w / 2, `${tag}: 提示 Label 需在膠囊內`);
    }
    // 卡片上下不超出盤面金框、金線置中不侵右側面板、星盤對齊卡片中心
    const frameId = canvasIdEnd !== null ? getPath(sceneDoc, canvasIdEnd, ['ReelFrame']) : null;
    const frameRect = frameId !== null ? nodeVisualRect(sceneDoc, frameId) : null;
    if (frameRect) {
      check(
        cardRect.top <= frameRect.top && cardRect.bottom >= frameRect.bottom && cardRect.left >= frameRect.left && cardRect.right <= frameRect.right,
        `${tag}: 卡片不得超出盤面金框`,
      );
    }
    const endCardNode = sceneDoc[endCardId];
    const sidebarId = canvasIdEnd !== null ? getPath(sceneDoc, canvasIdEnd, ['Sidebar']) : null;
    const panelId = sidebarId !== null ? getPath(sceneDoc, sidebarId, ['FreeGamePanel']) : null;
    const panelLocalRect = panelId !== null ? nodeVisualRect(sceneDoc, panelId) : null;
    const sidebarNode = sidebarId !== null ? sceneDoc[sidebarId] : null;
    const panelLeft = panelLocalRect && sidebarNode ? sidebarNode._lpos.x + panelLocalRect.left : null;
    for (const name of ['LeftLine', 'RightLine']) {
      const id = getPath(sceneDoc, endCardId, [name]);
      const rect = id !== null ? nodeVisualRect(sceneDoc, id) : null;
      if (!rect) {
        check(false, `${tag}: 缺少金線 ${name}`);
        continue;
      }
      check(Math.abs((rect.top + rect.bottom) / 2) <= 0.01, `${tag}: ${name} 需垂直置中對齊卡片中心`);
      const canvasLeft = endCardNode._lpos.x + rect.left;
      const canvasRight = endCardNode._lpos.x + rect.right;
      if (frameRect) {
        check(canvasLeft >= frameRect.left && canvasRight <= frameRect.right, `${tag}: ${name} 不得超出盤面框寬`);
      }
      if (name === 'RightLine' && panelLeft !== null) {
        check(canvasRight <= panelLeft, `${tag}: RightLine 不得侵入右側面板`);
      }
    }
    const endDiscId = getPath(sceneDoc, endRootId, ['StarDisc']);
    if (endDiscId !== null) {
      const discNode = sceneDoc[endDiscId];
      check(
        discNode._lpos.x === endCardNode._lpos.x && discNode._lpos.y === endCardNode._lpos.y,
        `${tag}: 星盤需對齊卡片中心`,
      );
    }
    // 掃光條為卡片子節點並限制在卡片內（56×280、18°、travel 205）
    const sweepId = getPath(sceneDoc, endCardId, ['Sweep']);
    const sweepNode = sweepId !== null ? sceneDoc[sweepId] : null;
    const sweepParent = sweepNode && sweepNode._parent ? sweepNode._parent.__id__ : null;
    const sweepRect = sweepId !== null ? nodeVisualRect(sceneDoc, sweepId) : null;
    const sweepSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'FreeGameEnd.ts'), 'utf8');
    const travelMatch = sweepSrc.match(/SWEEP_TRAVEL\s*=\s*(\d+(?:\.\d+)?)/);
    const angleMatch = sweepSrc.match(/SWEEP_ANGLE\s*=\s*(\d+(?:\.\d+)?)/);
    const travel = travelMatch ? Number(travelMatch[1]) : NaN;
    const sweepAngle = angleMatch ? Number(angleMatch[1]) : NaN;
    if (sweepNode && sweepRect) {
      const rad = (sweepAngle * Math.PI) / 180;
      const rotatedHalfW = (sweepRect.w * Math.cos(rad) + sweepRect.h * Math.sin(rad)) / 2;
      const rotatedHalfH = (sweepRect.w * Math.sin(rad) + sweepRect.h * Math.cos(rad)) / 2;
      check(
        sweepParent === endCardId && sweepRect.w === 56 && sweepRect.h === 280,
        `${tag}: Sweep 需為卡片子節點且尺寸 56×280（實際 parent=${sweepParent} ${sweepRect.w}×${sweepRect.h}）`,
      );
      check(
        Number.isFinite(travel) && Number.isFinite(sweepAngle) && travel + rotatedHalfW <= cardRect.w / 2 + 0.01 && rotatedHalfH <= cardRect.h / 2 + 0.01,
        `${tag}: 掃光條需裁切在卡內（travel ${travel} + 旋轉半寬 ${rotatedHalfW.toFixed(1)} ≤ ${cardRect.w / 2}，半高 ${rotatedHalfH.toFixed(1)} ≤ ${cardRect.h / 2}）`,
      );
    }
    // 無重複資產：fg_* PNG 仍為既有 11 張，結算卡只重用既有 SpriteFrame
    const uiDir = join(ASSETS, 'textures', 'slot53', 'ui');
    const fgFiles = readdirSync(uiDir)
      .filter((f) => /^fg_.*\.png$/.test(f))
      .sort();
    const expectedFg = [
      'fg_capsule.png',
      'fg_card_bg.png',
      'fg_card_border.png',
      'fg_corner.png',
      'fg_gold_dot.png',
      'fg_gold_line.png',
      'fg_star_disc.png',
      'fg_star_trail.png',
      'fg_stardust.png',
      'fg_sweep.png',
      'fg_vignette.png',
    ];
    check(
      JSON.stringify(fgFiles) === JSON.stringify(expectedFg),
      `${tag}: 不得新增重複 fg 圖源（實際 ${fgFiles.join(', ')}）`,
    );
    const allowedFrames = new Set([
      'fg_vignette',
      'fg_star_disc',
      'fg_card_bg',
      'fg_card_border',
      'fg_corner',
      'fg_gold_line',
      'fg_capsule',
      'fg_sweep',
    ]);
    const usedFrames = new Set();
    const walkEndSprites = (id) => {
      const n = sceneDoc[id];
      const spId = componentOfType(sceneDoc, id, 'cc.Sprite');
      if (spId !== null) {
        const sp = sceneDoc[spId];
        const uuid = sp._spriteFrame ? sp._spriteFrame.__uuid__ : null;
        const resolved = uuid ? resolveUuid(uuid) : null;
        if (resolved) {
          const baseName = resolved.entry.path.replace(/\\/g, '/').split('/').pop().replace(/\.png\.meta$/, '');
          usedFrames.add(baseName);
          check(allowedFrames.has(baseName), `${tag}: 結算卡不得引用新圖源（${baseName}）`);
        }
      }
      for (const childId of nodeChildren(sceneDoc, id)) {
        walkEndSprites(childId);
      }
    };
    walkEndSprites(endRootId);
    check(usedFrames.size > 0, `${tag}: 需重用既有 fg_* SpriteFrame`);
    // 沿用已合併 order 值（與報獎互斥顯示，不新增切細）
    const allowedOrders = new Set([450, 480, 490, 491, 500, 515]);
    const endOrders = new Set();
    const walkEndOrders = (id) => {
      const n = sceneDoc[id];
      const soId = componentOfType(sceneDoc, id, 'cc.Sorting2D');
      if (componentOfType(sceneDoc, id, 'cc.Sprite') !== null || componentOfType(sceneDoc, id, 'cc.Label') !== null) {
        const order = soId !== null ? sceneDoc[soId]._sortingOrder : null;
        endOrders.add(order);
        check(allowedOrders.has(order), `${tag}: ${n._name} order ${order} 不在既有已合併 order 值內（不新增切細）`);
      }
      for (const childId of nodeChildren(sceneDoc, id)) {
        walkEndOrders(childId);
      }
    };
    walkEndOrders(endRootId);
    for (const expectedOrder of [450, 480, 490, 491, 500, 515]) {
      check(endOrders.has(expectedOrder), `${tag}: 需沿用既有 order ${expectedOrder}`);
    }
    // 結算元件行為與 Slot53App 串接斷言
    const appSrcEnd = readFileSync(join(ASSETS, 'scripts', 'slot53', 'Slot53App.ts'), 'utf8');
    const commonEndSrc = readFileSync(join(ASSETS, 'scripts', 'common', 'freeGameEnd.ts'), 'utf8');
    check(
      sweepSrc.includes('freeGameEndStatsText(opts.totalSpins, opts.maxMultiplier)') &&
        sweepSrc.includes('this.statsLabel.node.active = statsText !== null') &&
        sweepSrc.includes('layoutFreeGameEndRows(statsText !== null)'),
      `${tag}: 統計列需只用後端 totalSpins／maxMultiplier，缺欄位時整列隱藏並依可見列重排置中`,
    );
    const formatFnSrc = commonEndSrc.slice(
      commonEndSrc.indexOf('export function formatSettlementAmount'),
      commonEndSrc.indexOf('export function settlementCountUpText'),
    );
    check(
      sweepSrc.includes('settlementCountUpText(this.totalWin, p)') &&
        sweepSrc.includes('formatSettlementAmount(this.totalWin)') &&
        commonEndSrc.includes('value <= 0') &&
        !formatFnSrc.includes('+'),
      `${tag}: 總贏分需 count-up 整數千分位、0 顯示 0、不加 + 號`,
    );
    check(
      sweepSrc.includes('fitFreeGameEndAmountScale(finalText, FG_END_AMOUNT_FONT, FG_END_AMOUNT_MAX_WIDTH)') &&
        sweepSrc.includes('this.amountLabel.node.setScale(s, s, 1)') &&
        commonEndSrc.includes('return maxWidth / width'),
      `${tag}: 大金額需依內區寬等比縮字不溢出`,
    );
    check(
      !sweepSrc.includes('presentFreeGameScatters') &&
        !sweepSrc.includes('RewardGlow') &&
        !sweepSrc.includes('GoldDot') &&
        !sweepSrc.includes('Trail_') &&
        !sweepSrc.includes('addComponent(Sorting2D)'),
      `${tag}: 結算不顯示 SCATTER 高亮／星軌／金點，且不新增 Sorting2D 切細`,
    );
    check(
      sweepSrc.includes("this.node.on(Node.EventType.TOUCH_END, this.handleTouch, this)") &&
        sweepSrc.includes('this.ctrl.isDialogActive()') &&
        sweepSrc.includes('this.handleEvent(this.ctrl.press())') &&
        appSrcEnd.includes('this.freeGameEnd?.isDialogActive()') &&
        appSrcEnd.includes('this.freeGameEnd.press()'),
      `${tag}: 點擊層／空白鍵／跳過鈕需共用單一入口，同幀只觸發一次`,
    );
    check(
      appSrcEnd.includes('await this.freeGameEnd.show({') &&
        appSrcEnd.includes('autoClose: this.autoActive') &&
        appSrcEnd.includes('this.setRoundWinHiddenForIntro(true)') &&
        appSrcEnd.includes('this.controlBar?.setSkipElevated(true)') &&
        appSrcEnd.includes('this.controlBar?.setSkipElevated(false)') &&
        appSrcEnd.includes('this.setRoundWinHiddenForIntro(false)'),
      `${tag}: 結算期間需隱藏本局贏分並提層跳過鈕，退出完成才恢復`,
    );
    const endFlow = appSrcEnd.slice(
      appSrcEnd.indexOf('private async showFreeGameEnd'),
      appSrcEnd.indexOf('/** 再觸發輕量橫幅'),
    );
    check(
      endFlow.includes('await this.freeGameEnd.show(') &&
        endFlow.includes('finally {') &&
        endFlow.includes('fgActionGuardUntil(Date.now())') &&
        endFlow.includes('setRoundWinHiddenForIntro(false)') &&
        endFlow.includes('setSkipElevated(false)'),
      `${tag}: 結算退場完成才恢復跳過鈕層級與本局贏分並設 ACTION_GUARD（僅退出交接）`,
    );
  }
}

function collectPaths(doc, nodeId, base, map) {
  map.set(nodeId, base);
  for (const childId of nodeChildren(doc, nodeId)) {
    const child = doc[childId];
    const next = base ? `${base}/${child._name}` : child._name;
    collectPaths(doc, childId, next, map);
  }
}

const MAX_LABEL_FONT_SIZE = 90; // 最大邏輯字級 45（報獎次數數字＝內文 15 的 3 倍）× 2
const MAX_LABEL_LINE_HEIGHT = 104; // 規格最大邏輯行高 52 × 2
// CHAR 字元圖集最佳化：統一邏輯字級與文字色票（與 tools/build-slot53-assets.mjs 一致）
const ALLOWED_LABEL_LOGICAL_SIZES = new Set([13, 15, 16, 20, 24, 30, 45]);
const ALLOWED_LABEL_COLORS = new Set(['#F4F7FF', '#9FB2DB', '#6F82AD', '#DEB969', '#1F1500']);
const observedLabelCombos = new Set();
let observedMaxFontSize = 0;
let observedMaxLineHeight = 0;

function labelColorHex(c) {
  const to = (n) => n.toString(16).padStart(2, '0');
  return `#${to(c.r)}${to(c.g)}${to(c.b)}`.toUpperCase();
}

let labelsChecked = 0;
function checkLabelScope(file, doc, rootId, specs) {
  const fileLabel = rel(file);
  const pathByNode = new Map();
  collectPaths(doc, rootId, '', pathByNode);
  const labelNodes = [];
  for (let i = 0; i < doc.length; i += 1) {
    if (doc[i] && doc[i].__type__ === 'cc.Label') {
      labelNodes.push(doc[i].node.__id__);
    }
  }
  const seenPaths = new Set();
  for (const nodeId of labelNodes) {
    const nodePath = pathByNode.get(nodeId);
    if (nodePath === undefined) {
      continue; // 不在這個 scope
    }
    const spec = specs[nodePath];
    if (!check(!!spec, `${fileLabel}: 未在規格表內的 Label 路徑 ${nodePath}`)) {
      continue;
    }
    seenPaths.add(nodePath);
    labelsChecked += 1;
    const node = doc[nodeId];
    const comp = doc[componentOfType(doc, nodeId, 'cc.Label')];
    const ui = doc[componentOfType(doc, nodeId, 'cc.UITransform')];
    const tag = `${fileLabel} Label ${nodePath}`;
    check(node._lscale.x === 0.5 && node._lscale.y === 0.5 && node._lscale.z === 1, `${tag} scale 應為 (0.5, 0.5, 1)`);
    check(ui._contentSize.width === spec.w * 2 && ui._contentSize.height === spec.h * 2, `${tag} UITransform 應為原尺寸兩倍 (${spec.w * 2}×${spec.h * 2})`);
    check(comp._fontSize === spec.fontSize * 2, `${tag} fontSize 應為原值兩倍 (${spec.fontSize * 2}，實際 ${comp._fontSize})`);
    check(comp._actualFontSize === spec.fontSize * 2, `${tag} actualFontSize 應為 ${spec.fontSize * 2}`);
    check(comp._lineHeight === spec.lineHeight * 2, `${tag} lineHeight 應為原值兩倍 (${spec.lineHeight * 2}，實際 ${comp._lineHeight})`);
    check(comp._fontSize <= MAX_LABEL_FONT_SIZE, `${tag} fontSize ${comp._fontSize} 超過合理上限 ${MAX_LABEL_FONT_SIZE}（規格最大字級 ×2）`);
    check(comp._lineHeight <= MAX_LABEL_LINE_HEIGHT, `${tag} lineHeight ${comp._lineHeight} 超過合理上限 ${MAX_LABEL_LINE_HEIGHT}`);
    observedMaxFontSize = Math.max(observedMaxFontSize, comp._fontSize);
    observedMaxLineHeight = Math.max(observedMaxLineHeight, comp._lineHeight);
    check(comp._overflow === 2, `${tag} Overflow 應為 SHRINK(2)`);
    check(comp._cacheMode === 2, `${tag} cacheMode 應為 CHAR(2)（實際 ${comp._cacheMode}）`);
    check(comp._isBold === false, `${tag} 不可用 isBold 假粗體`);
    check(comp._isSystemFontUsed === false && comp._fontFamily === 'NotoSansTC', `${tag} 應使用 NotoSansTC 字型檔`);
    const expectedFontUuid = spec.bold ? FONT_UUIDS.Bold : FONT_UUIDS.Regular;
    const expectedStyle = spec.bold ? 'Bold' : 'Regular';
    check(comp._font && comp._font.__uuid__ === expectedFontUuid, `${tag} 字型應為 NotoSansTC-${expectedStyle}`);
    check(comp._font && comp._font.__expectedType__ === 'cc.TTFFont', `${tag} 字型 expectedType 應為 cc.TTFFont`);
    check(ALLOWED_LABEL_LOGICAL_SIZES.has(spec.fontSize), `${tag} 邏輯字級 ${spec.fontSize} 不在統一表 ${[...ALLOWED_LABEL_LOGICAL_SIZES].join('/')}`);
    const colorHex = labelColorHex(comp._color);
    check(ALLOWED_LABEL_COLORS.has(colorHex), `${tag} 顏色 ${colorHex} 不在統一文字色票 ${[...ALLOWED_LABEL_COLORS].join('/')}`);
    observedLabelCombos.add(`${comp._fontSize}|${comp._font ? comp._font.__uuid__ : 'none'}|${colorHex}`);

    // 標籤視覺範圍不可超出父節點（所屬面板／按鈕／卡片）
    const parentId = node._parent ? node._parent.__id__ : null;
    const parent = parentId !== null ? doc[parentId] : null;
    const parentUiId = parentId !== null ? componentOfType(doc, parentId, 'cc.UITransform') : null;
    if (parent && parentUiId !== null) {
      const pui = doc[parentUiId];
      const pax = pui._anchorPoint.x;
      const pay = pui._anchorPoint.y;
      const pw = pui._contentSize.width;
      const ph = pui._contentSize.height;
      const vw = ui._contentSize.width * node._lscale.x;
      const vh = ui._contentSize.height * node._lscale.y;
      const ax = ui._anchorPoint.x;
      const ay = ui._anchorPoint.y;
      const left = node._lpos.x - ax * vw;
      const right = node._lpos.x + (1 - ax) * vw;
      const bottom = node._lpos.y - ay * vh;
      const top = node._lpos.y + (1 - ay) * vh;
      const pLeft = -pax * pw;
      const pRight = (1 - pax) * pw;
      const pBottom = -pay * ph;
      const pTop = (1 - pay) * ph;
      check(left >= pLeft - 0.01 && right <= pRight + 0.01 && bottom >= pBottom - 0.01 && top <= pTop + 0.01,
        `${tag} 超出父節點 ${parent._name} 範圍：label [${left.toFixed(1)}, ${right.toFixed(1)}]×[${bottom.toFixed(1)}, ${top.toFixed(1)}]，parent [${pLeft.toFixed(1)}, ${pRight.toFixed(1)}]×[${pBottom.toFixed(1)}, ${pTop.toFixed(1)}]`);
    }
  }
  for (const path of Object.keys(specs)) {
    check(seenPaths.has(path), `${fileLabel}: 缺少規格中的 Label ${path}`);
  }
  return { pathByNode, labelNodes };
}

for (const name of PREFAB_NAMES) {
  const file = join(PREFAB_DIR, `${name}.prefab`);
  const doc = docs[file];
  if (doc) {
    checkLabelScope(file, doc, 1, PREFAB_LABEL_SPECS[name]);
  }
}
if (sceneDoc) {
  const canvasId = findChildByName(sceneDoc, 1, 'Canvas');
  const sceneSpecs = { ...SCENE_EXTRA_LABEL_SPECS };
  for (const [prefabName, prefix] of [
    ['TopBar', 'TopBar'],
    ['ControlBar', 'ControlBar'],
    ['FreeGamePanel', 'Sidebar/FreeGamePanel'],
    ['HelpOverlay', 'HelpOverlay'],
  ]) {
    for (const [p, spec] of Object.entries(PREFAB_LABEL_SPECS[prefabName])) {
      sceneSpecs[`${prefix}/${p}`] = spec;
    }
  }
  if (canvasId !== null) {
    checkLabelScope(SCENE_PATH, sceneDoc, canvasId, sceneSpecs);
  }
}

// 符號無文字化：Symbol 不應有名稱標籤／高亮框，保留金額標籤（文字描邊）；SymbolView 不再有名稱相關程式
{
  const symbolDoc = docs[join(PREFAB_DIR, 'Symbol.prefab')];
  if (symbolDoc) {
    check(getPath(symbolDoc, 1, ['NameLabel']) === null, 'Symbol.prefab 不應有 NameLabel（符號無文字化）');
    check(getPath(symbolDoc, 1, ['Highlight']) === null, 'Symbol.prefab 不應有 Highlight（高亮框改由 ReelView 特效層管理，不在 Mask 下）');
    check(getPath(symbolDoc, 1, ['AmountBg']) === null, 'Symbol.prefab 不應有 AmountBg（MONEY 金額不加底襯）');
    const amountUiPath = join(ASSETS, 'textures', 'slot53', 'ui');
    check(!existsSync(join(amountUiPath, 'amount_bg.png')), 'ui/amount_bg.png 應已移除（星幣金額不加底襯）');
    check(!existsSync(join(amountUiPath, 'amount_bg.png.meta')), 'ui/amount_bg.png.meta 應已移除（星幣金額不加底襯）');
    const amountNode = getPath(symbolDoc, 1, ['AmountLabel']);
    check(amountNode !== null, 'Symbol.prefab 應保留 AmountLabel');
    if (amountNode !== null) {
      const ui = symbolDoc[componentOfType(symbolDoc, amountNode, 'cc.UITransform')];
      const node = symbolDoc[amountNode];
      const label = symbolDoc[componentOfType(symbolDoc, amountNode, 'cc.Label')];
      check(ui._contentSize.width * node._lscale.x <= 150 - 2 * 15, 'Symbol.prefab AmountLabel 視覺寬度應 ≤ 120');
      check(label && label._enableOutline === true && label._outlineWidth > 0, 'Symbol.prefab AmountLabel 需開啟文字描邊（不依賴名牌框）');
    }
    const specialNode = getPath(symbolDoc, 1, ['SpecialLabel']);
    check(specialNode !== null, 'Symbol.prefab 應有 SpecialLabel（WILD／SCATTER 文字標籤）');
    if (specialNode !== null) {
      const label = symbolDoc[componentOfType(symbolDoc, specialNode, 'cc.Label')];
      check(label && label._enableOutline === true && label._outlineWidth > 0, 'Symbol.prefab SpecialLabel 需開啟文字描邊');
    }
  }
  const symbolSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'SymbolView.ts'), 'utf8');
  check(!symbolSrc.includes('nameLabel'), 'SymbolView 不應再有 nameLabel @property');
  check(
    !symbolSrc.includes('amountBg') && !symbolSrc.includes('amount_bg'),
    'SymbolView 不應再參照 AmountBg／amount_bg（星幣金額不加底襯）',
  );
  check(
    symbolSrc.includes('SHRUNK_ICON_SCALE = 0.78') &&
      symbolSrc.includes('this.icon.node.setScale(iconScale, iconScale, 1)') &&
      symbolSrc.includes("const hasTextLabel = cell.symbol === 'WILD' || cell.symbol === 'SCATTER'") &&
      symbolSrc.includes('this.icon.node.setPosition(0, shrinkIcon ? SHRUNK_ICON_Y : 0, 0)') &&
      symbolSrc.includes('this.specialLabel.node.active = hasTextLabel') &&
      symbolSrc.includes("this.specialLabel.string = hasTextLabel ? cell.symbol : ''"),
    'SymbolView 需在每次 setSymbol 重設圖示 scale/位置並開關 WILD／SCATTER 文字標籤（pool 重用不殘留）',
  );
  const genSrc = readFileSync(join(ROOT, 'tools', 'generate-assets.mjs'), 'utf8');
  check(
    !genSrc.includes('symbolManifest') && !genSrc.includes('SYMBOL_BUILDERS'),
    'generate-assets.mjs 不可再產生或覆寫 symbols/（外部 game-icons 素材）',
  );
  check(!genSrc.includes('amount_bg'), 'generate-assets.mjs 不可再產生 amount_bg.png（星幣金額不加底襯）');
  const attributionPath = join(ASSETS, 'textures', 'ATTRIBUTION.md');
  if (check(existsSync(attributionPath), '缺少 assets/textures/ATTRIBUTION.md')) {
    const attribution = readFileSync(attributionPath, 'utf8');
    check(
      attribution.includes('game-icons.net') &&
        attribution.includes('CC BY 3.0') &&
        attribution.includes('Lorc') &&
        attribution.includes('Delapouite') &&
        attribution.includes('Willdabeast'),
      'ATTRIBUTION.md 需標註 symbols 來自 game-icons.net、CC BY 3.0 與作者 Lorc／Delapouite／Willdabeast',
    );
  }
  check(!symbolSrc.includes('SYMBOL_LABELS'), 'SymbolView 不應再引用 SYMBOL_LABELS');
  check(!symbolSrc.includes('highlight:'), 'SymbolView 不應再有 highlight @property（高亮框在 ReelView 特效層）');
}

// 符號圖示檔案已重新產生（無名牌／無文字透明底）：以 generate-assets 產出的 manifest 比對 sha256
{
  const manifestPath = join(ROOT, 'tools', 'symbol-icons-manifest.json');
  if (check(existsSync(manifestPath), '缺少 tools/symbol-icons-manifest.json（請重跑 node tools/generate-assets.mjs）')) {
    const manifest = readJson(manifestPath);
    const symbolKeys = Object.keys(SYMBOL_IMAGES);
    check(Object.keys(manifest).length === symbolKeys.length, `symbol-icons-manifest 應有 ${symbolKeys.length} 個符號（實際 ${Object.keys(manifest).length}）`);
    for (const key of symbolKeys) {
      const entry = manifest[key];
      if (!check(!!entry, `symbol-icons-manifest 缺少 ${key}`)) {
        continue;
      }
      const filePath = join(ROOT, entry.file);
      if (!check(existsSync(filePath), `缺少符號圖示 ${entry.file}`)) {
        continue;
      }
      const buf = readFileSync(filePath);
      const sha = createHash('sha256').update(buf).digest('hex');
      check(entry.width === 256 && entry.height === 256, `${entry.file} 尺寸應為 256×256`);
      check(sha === entry.sha256, `${entry.file} 與 symbol-icons-manifest 不一致（請重跑 node tools/generate-assets.mjs）`);
    }
  }
}

// 符號圖示不可被 trim 拉伸：meta trimType=none 且保留完整 raw 正方形；Icon 不套 trim rect
{
  for (const key of Object.keys(SYMBOL_IMAGES)) {
    const metaName = SYMBOL_IMAGES[key];
    const entry = imageMetaByName[metaName];
    if (!check(!!entry, `缺少符號圖示 meta: ${metaName}`)) {
      continue;
    }
    const sfKey = Object.keys(entry.meta.subMetas || {}).find((k) => entry.meta.subMetas[k].importer === 'sprite-frame');
    if (!check(!!sfKey, `${metaName}.png.meta 缺少 sprite-frame subMeta`)) {
      continue;
    }
    const ud = entry.meta.subMetas[sfKey].userData;
    check(ud.trimType === 'none', `${metaName}.png.meta trimType 應為 none（不可 trim 後拉伸）`);
    check(ud.rawWidth === 256 && ud.rawHeight === 256, `${metaName}.png.meta raw 尺寸應為 256×256`);
    check(ud.width === ud.rawWidth && ud.height === ud.rawHeight, `${metaName}.png.meta width/height 應等於 rawWidth/rawHeight（實際 ${ud.width}×${ud.height}）`);
    check(ud.trimX === 0 && ud.trimY === 0 && ud.offsetX === 0 && ud.offsetY === 0, `${metaName}.png.meta trim/offset 應為 0`);
    const v = ud.vertices;
    check(
      v && v.minPos && v.maxPos
        && v.minPos[0] === -ud.rawWidth / 2 && v.minPos[1] === -ud.rawHeight / 2
        && v.maxPos[0] === ud.rawWidth / 2 && v.maxPos[1] === ud.rawHeight / 2,
      `${metaName}.png.meta vertices 應為完整 raw 矩形`,
    );
  }
  const symbolDoc = docs[join(PREFAB_DIR, 'Symbol.prefab')];
  if (symbolDoc) {
    const iconNode = getPath(symbolDoc, 1, ['Icon']);
    if (iconNode !== null) {
      const sprite = symbolDoc[componentOfType(symbolDoc, iconNode, 'cc.Sprite')];
      const ui = symbolDoc[componentOfType(symbolDoc, iconNode, 'cc.UITransform')];
      check(sprite && sprite._isTrimmedMode === false, 'Symbol.prefab Icon Sprite 需關閉 _isTrimmedMode（使用完整 raw 正方形）');
      check(ui && ui._contentSize.width === ui._contentSize.height, 'Symbol.prefab Icon 需為正方形（150×150）');
    }
  }
  // 任何參照符號 SpriteFrame 的 Sprite：顯示長寬比必須與原始圖一致（含說明賠付表小圖示）
  for (const file of filesToCheck) {
    const doc = docs[file];
    if (!doc) {
      continue;
    }
    for (let i = 0; i < doc.length; i += 1) {
      const comp = doc[i];
      if (!comp || comp.__type__ !== 'cc.Sprite' || !comp._spriteFrame || !comp._spriteFrame.__uuid__) {
        continue;
      }
      const resolved = resolveUuid(comp._spriteFrame.__uuid__);
      if (!resolved || !resolved.sub || resolved.sub.importer !== 'sprite-frame') {
        continue;
      }
      const pathStr = resolved.entry.path.replace(/\\/g, '/');
      if (!pathStr.includes('/textures/slot53/symbols/')) {
        continue;
      }
      const ud = resolved.sub.userData;
      const nodeId = comp.node ? comp.node.__id__ : null;
      const node = nodeId !== null ? doc[nodeId] : null;
      const uiId = nodeId !== null ? componentOfType(doc, nodeId, 'cc.UITransform') : null;
      const ui = uiId !== null ? doc[uiId] : null;
      if (!node || !ui) {
        continue;
      }
      const visualW = ui._contentSize.width * node._lscale.x;
      const visualH = ui._contentSize.height * node._lscale.y;
      const rawRatio = ud.rawWidth / ud.rawHeight;
      const visualRatio = visualW / visualH;
      check(Math.abs(visualRatio - rawRatio) < 0.01, `${rel(file)} ${node._name} 符號圖示顯示長寬比 ${visualRatio.toFixed(3)} 應等於原始圖 ${rawRatio.toFixed(3)}（不可拉伸）`);
    }
  }
}

// 步驟 3.5：中獎改無框呈現；SCATTER 期待改垂直能量通道（全程序繪製，無矩形框／徽章）
{
  const reelSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ReelView.ts'), 'utf8');
  check(reelSrc.includes("new Node('Effects')"), 'ReelView 需建立獨立 Effects 特效層');
  check(!/container\.addChild\([^)]*(highlight|anticipation|Fx)/i.test(reelSrc), 'ReelView 期待光效不可加進 Mask 容器');
  // 單一盤面 Mask（BoardMask）：移除 5 欄各自 Mask，欄位搬入同一子樹、Effects 留在 Mask 外
  check(
    (reelSrc.match(/addComponent\(Mask\)/g) || []).length === 1 &&
      reelSrc.includes("new Node('BoardMask')") &&
      reelSrc.includes('boardMask.type = Mask.Type.GRAPHICS_RECT') &&
      reelSrc.includes('boardMaskUi.setContentSize(reelGridWidth(), reelGridHeight())') &&
      reelSrc.includes('boardMaskUi.setAnchorPoint(0.5, 0.5)') &&
      reelSrc.includes('boardMaskNode.setPosition(0, 0, 0)') &&
      reelSrc.includes('boardMaskNode.addChild(container)') &&
      !/container\.addComponent\(Mask\)/.test(reelSrc),
    'ReelView 需改為單一盤面 BoardMask（GRAPHICS_RECT、782×466、中心對齊盤面內緣），5 欄搬入其子樹且無欄 Mask 殘留',
  );
  check(
    reelSrc.includes('container.setPosition((col - (BOARD_COLUMNS - 1) / 2) * pitch, 0, 0)') &&
      !/root\.addChild\(container\)/.test(reelSrc) &&
      reelSrc.includes('root.addChild(effects)') &&
      !/boardMaskNode\.addChild\(effects\)/.test(reelSrc),
    '5 欄搬入 BoardMask 子樹維持原世界座標公式；Effects 特效層需留在 Mask 外',
  );
  check(
    reelSrc.includes('boardMaskSorting.sortingLayer = 0') &&
      reelSrc.includes('boardMaskSorting.sortingOrder = 190') &&
      reelSrc.includes('containerSorting.sortingLayer = 0') &&
      reelSrc.includes('containerSorting.sortingOrder = 190'),
    'BoardMask 沿用原 Mask sortingOrder 190 與 layer 0，欄容器排序維持不變',
  );
  {
    let staticMaskComponents = 0;
    for (const [file, doc] of Object.entries(docs)) {
      if (!doc) {
        continue;
      }
      for (const obj of doc) {
        if (obj && obj.__type__ === 'cc.Mask') {
          staticMaskComponents += 1;
        }
      }
    }
    check(staticMaskComponents === 0, '場景／prefab 不應殘留靜態欄 Mask（BoardMask 由 ReelView 執行時建立）');
    const appSrcMask = readFileSync(join(ASSETS, 'scripts', 'slot53', 'Slot53App.ts'), 'utf8');
    check(
      appSrcMask.includes('canvasUi.convertToNodeSpaceAR(fromNode.worldPosition)') &&
        appSrcMask.includes('this.node.addChild(coin)'),
      '星幣飛行起點需以符號節點世界座標換算，且 FlyCoin 留在 Canvas 外層（不在 BoardMask 子樹）',
    );
  }
  check(!reelSrc.includes('highlightFrame') && !reelSrc.includes('Highlight_'), '中獎高亮改無框呈現，ReelView 不應再建立 highlightFrame 矩形框');
  check(reelSrc.includes('presentWinningCells') && reelSrc.includes('setDimmed(!on)'), 'ReelView 需以中獎符號原亮度脈動＋其餘符號壓暗呈現');
  check(
    !reelSrc.includes('anticipationFrame') &&
      !reelSrc.includes('anticipation_frame') &&
      !reelSrc.includes('Anticipation_') &&
      !reelSrc.includes('AnticipationBadge') &&
      !reelSrc.includes('boldFont') &&
      !reelSrc.includes('SCATTER 期待'),
    '舊期待矩形框、四角角標、徽章與 boldFont 需完全移除（無殘留死碼）',
  );
  check(
    !/addComponent\(Graphics\)/.test(reelSrc) && !reelSrc.includes('Graphics.LineCap'),
    'ReelView 期待光效需純 PNG Sprite，不得使用 Graphics 程序繪製',
  );
  check(
    reelSrc.includes('createFxSprite(') &&
      reelSrc.includes("'FxCurtain'") &&
      reelSrc.includes("'FxWarmFlash'") &&
      reelSrc.includes('FxStreak_') &&
      reelSrc.includes('FxArc_') &&
      reelSrc.includes('FxRail_') &&
      reelSrc.includes('FxComet_') &&
      reelSrc.includes('FxPort_') &&
      reelSrc.includes('FxParticle_'),
    'ReelView 需以 PNG Sprite 建立光幕／速度紋／引力連線／雙軌光束／彗星／投射光口／粒子／暖金閃光',
  );
  check(
    reelSrc.includes('fxCurtainFrame') &&
      reelSrc.includes('fxWarmFlashFrame') &&
      reelSrc.includes('fxStreakFrame') &&
      reelSrc.includes('fxRailCyanFrame') &&
      reelSrc.includes('fxRailPurpleFrame') &&
      reelSrc.includes('fxArcFrame') &&
      reelSrc.includes('fxCometCyanFrame') &&
      reelSrc.includes('fxCometPurpleFrame') &&
      reelSrc.includes('fxPortFrame') &&
      reelSrc.includes('fxParticleCyanFrame') &&
      reelSrc.includes('fxParticlePurpleFrame'),
    'ReelView 需以 @property SpriteFrame 參照全部 fx PNG 資產',
  );
  check(
    reelSrc.includes('FX_LAYER_CURTAIN = 195') &&
      reelSrc.includes('FX_LAYER_STREAKS = 196') &&
      reelSrc.includes('FX_LAYER_ARCS = 208') &&
      reelSrc.includes('FX_LAYER_BEAMS = 270') &&
      reelSrc.includes('FX_LAYER_COMETS = 271') &&
      reelSrc.includes('FX_LAYER_PORTS = 272') &&
      reelSrc.includes('FX_LAYER_PARTICLES = 274') &&
      reelSrc.includes('FX_LAYER_FLASH = 276'),
    '期待光效圖層順序需為：光幕(195)→速度紋(196)→符號(200)→連線(208)→已停SCATTER(220)→光束(270)→彗星(271)→光口(272)→粒子(274)→暖金(276)',
  );
  check(
    reelSrc.includes('updateFxCurtain(') &&
      reelSrc.includes('updateFxStreaks(') &&
      reelSrc.includes('updateFxArcs(') &&
      reelSrc.includes('updateFxBeams(') &&
      reelSrc.includes('updateFxPorts(') &&
      reelSrc.includes('updateFxParticles(') &&
      reelSrc.includes('updateFxFlash('),
    'ReelView 需更新光幕速度紋、引力連線、雙軌光束、投射光口、粒子與成功暖金閃光 Sprite',
  );
  check(
    reelSrc.includes('FX_PARTICLE_COUNT = 12') &&
      /FX_PARTICLE_COUNT\s*=\s*(?:[1-9]|1[0-2])\b/.test(reelSrc) &&
      reelSrc.includes('Math.min(this.fxParticleSeeds.length, this.fxParticleSprites.length, FX_PARTICLE_COUNT)'),
    '單欄粒子同時 ≤12 顆',
  );
  check(
    reelSrc.includes('fxRailPurpleFrame') &&
      reelSrc.includes('fxCometPurpleFrame') &&
      reelSrc.includes('fxParticlePurpleFrame') &&
      reelSrc.includes('fxWarmFlashFrame') &&
      reelSrc.includes('FX_RAIL_EDGE_LIMIT') &&
      !reelSrc.includes('FX_RAIL_CORNER_ZONE') &&
      !reelSrc.includes('FX_RAIL_CORNER_INSET') &&
      reelSrc.includes('FX_GRID_HALF_W - 10'),
    '最後欄強階需切換青白+電紫 PNG；雙軌（含第 5 欄右軌）全程直線不內縮，僅限制在盤面內緣；成功使用暖金 PNG 閃光',
  );
  for (const fxName of [
    'fx_curtain',
    'fx_warm_flash',
    'fx_streak',
    'fx_rail_cyan',
    'fx_rail_purple',
    'fx_arc_line',
    'fx_comet_cyan',
    'fx_comet_purple',
    'fx_port',
    'fx_particle_cyan',
    'fx_particle_purple',
  ]) {
    check(
      existsSync(join(ASSETS, 'textures', 'slot53', 'ui', `${fxName}.png`)) &&
        existsSync(join(ASSETS, 'textures', 'slot53', 'ui', `${fxName}.png.meta`)),
      `缺少期待光效 PNG 資產：${fxName}.png／.meta`,
    );
  }
  check(
    reelSrc.includes('FX_ARC_BODY_RADIUS') &&
      reelSrc.includes("const side: 'left' | 'right' = src.x < focusX ? 'left' : 'right'") &&
      reelSrc.includes('isArcsOn()') &&
      reelSrc.includes('buildFxArcPoints('),
    '引力連線需繞開 SCATTER 本體、連向近側光軌，空檔不指舊欄',
  );
  check(
    reelSrc.includes('syncAnticipation') &&
      reelSrc.includes('clearAnticipationImmediate') &&
      reelSrc.includes('isColumnSpinning') &&
      reelSrc.includes('flashScatterCells') &&
      reelSrc.includes('anticipationStopEase') &&
      reelSrc.includes('AnticipationFxTimeline'),
    'ReelView 需支援單欄聚焦期待同步、急停清除、接棒轉動檢查、單顆閃光與期待停輪曲線',
  );
  check(
    reelSrc.includes('fxTimeline.sync(state, { fadeMs: opts.frameFadeMs })') &&
      reelSrc.includes('if (opts.pulseInstant)') &&
      reelSrc.includes('this.fxTimeline.clearImmediate()') &&
      reelSrc.includes('this.hideAllFxSprites()'),
    '光效清除需接既有取消入口：急停/強制中斷 0ms clearImmediate＋隱藏全部 FX Sprite；正常退場走淡出',
  );
  const symbolSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'SymbolView.ts'), 'utf8');
  check(symbolSrc.includes('PULSE_SCALE') && symbolSrc.includes('repeatForever'), '中獎符號需輕微放大脈動（repeatForever）');
  check(
    symbolSrc.includes('setAnticipationDim') &&
      symbolSrc.includes('setAnticipationPulse') &&
      symbolSrc.includes('ANTICIPATION_PULSE_SCALE') &&
      symbolSrc.includes('ANTICIPATION_PULSE_STRONG_SCALE') &&
      symbolSrc.includes('ANTICIPATION_DIM_STRONG_COLOR') &&
      symbolSrc.includes('setAnticipationShrink') &&
      symbolSrc.includes('ANTICIPATION_SHRINK_SCALE = 0.95') &&
      symbolSrc.includes('setAnticipationElevated') &&
      symbolSrc.includes('flashScatter') &&
      symbolSrc.includes('clearTransientState'),
    'SymbolView 需支援期待壓暗一般／強階、已停 SCATTER 脈動（≤1.08）、中心微縮 5%、圖層提升、單顆閃光',
  );
  check(
    /ANTICIPATION_PULSE_STRONG_SCALE\s*=\s*1\.0[0-8]/.test(symbolSrc) && /ANTICIPATION_PULSE_SCALE\s*=\s*1\.0[0-8]/.test(symbolSrc),
    '期待 SCATTER 脈動縮放需 ≤1.08',
  );
  check(
    /ANTICIPATION_SHRINK_SCALE\s*=\s*0\.9[4-6]/.test(symbolSrc),
    '期待欄符號中心微縮需在 4–6%（0.94–0.96）',
  );
  const anticSrc = readFileSync(join(ASSETS, 'scripts', 'common', 'anticipation.ts'), 'utf8');
  check(
    anticSrc.includes('class AnticipationFxTimeline') &&
      anticSrc.includes('clearImmediate()') &&
      anticSrc.includes('hasResidual()') &&
      anticSrc.includes('ANTICIPATION_FX_DEFAULT_FADE_MS') &&
      anticSrc.includes('ANTICIPATION_FX_COMPLETE_FLASH_MS') &&
      anticSrc.includes("state.phase === 'complete'"),
    'anticipation.ts 需提供光效時間軸（淡出、暖金閃光、0ms clearImmediate、hasResidual）',
  );
  check(
    anticSrc.includes('class AnticipationController') &&
      anticSrc.includes('onColumnSettled') &&
      anticSrc.includes('onGapElapsed') &&
      anticSrc.includes('onQuickStop') &&
      anticSrc.includes('scatterCount === 2') &&
      anticSrc.includes('findAnticipationTriggerCol') &&
      anticSrc.includes('anticipationStopEase'),
    'anticipation.ts 需提供期待狀態控制器（嚴格 ===2 觸發、空檔接棒、急停清除、停輪曲線）',
  );
  check(
    !readFileSync(join(ASSETS, 'scripts', 'common', 'reelStrip.ts'), 'utf8').includes('findAnticipationTriggerCol'),
    '舊 findAnticipationTriggerCol 已移至 anticipation.ts，reelStrip 不可留死碼',
  );
  check(
    anticSrc.includes("phase = 'complete'") &&
      anticSrc.includes("phase = 'miss'") &&
      anticSrc.includes("phase = 'cancelled'") &&
      anticSrc.includes('scatterCount >= 3'),
    'anticipation.ts 需覆蓋集滿 3 顆、最終落空與急停取消三種收尾',
  );
  const appSrcForWin = readFileSync(join(ASSETS, 'scripts', 'slot53', 'Slot53App.ts'), 'utf8');
  check(!appSrcForWin.includes('setHighlight(') && appSrcForWin.includes('presentWinningCells'), 'Slot53App 中獎演出需統一呼叫 presentWinningCells');
}

// HelpOverlay 動態生成標籤原始碼檢查（統一 helper、scale 0.5、CHAR、字型、Sorting2D）
const helpSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'HelpOverlay.ts'), 'utf8');
check(helpSrc.includes('node.setScale(0.5, 0.5, 1)'), 'HelpOverlay 動態 Label 需設 scale 0.5');
check(helpSrc.includes('width * 2') && helpSrc.includes('height * 2'), 'HelpOverlay 動態 Label UITransform 尺寸需加倍');
check(helpSrc.includes('fontSize * 2') && helpSrc.includes('lineHeight * 2'), 'HelpOverlay 動態 Label 字級/行高需加倍');
check(helpSrc.includes('Label.CacheMode.CHAR'), 'HelpOverlay 動態 Label 需設 CacheMode.CHAR');
check(helpSrc.includes('label.font = font') && helpSrc.includes('label.isBold = false'), 'HelpOverlay 動態 Label 需用 Bold/Regular 字型檔而非 isBold');
check(helpSrc.includes('node.addComponent(Sorting2D)'), 'HelpOverlay 動態 Label 需加 Sorting2D');
check(
  helpSrc.includes('const width = 420;') &&
    helpSrc.includes('width: 276') &&
    helpSrc.includes('width: 266') &&
    helpSrc.includes('（多個 WILD 不重複）。') &&
    helpSrc.includes('（上限 ×'),
  'HelpOverlay 欄位文字需內縮（左 266／中 276／右 420）並手動換行，避免超出面板或括號掉行',
);
check(helpSrc.includes('sortingOrder = 420') && helpSrc.includes('sortingOrder = 415'), 'HelpOverlay 動態排序需分層（文字 420、連線小圖與符號小圖示 415）');
check(
  helpSrc.includes('SPECIAL_ICON_SIZE = 28') &&
    helpSrc.includes("symbolLibrary?.getFrame('WILD')") &&
    helpSrc.includes("symbolLibrary?.getFrame('MONEY')") &&
    helpSrc.includes("symbolLibrary?.getFrame('SCATTER')"),
  'HelpOverlay 需在 WILD／MONEY 說明段落前與 Scatter 標題旁加 28×28 特殊符號圖示（SymbolLibrary 同一批 SpriteFrame）',
);
check(
  helpSrc.includes("symbolLibrary?.getFrame('SCATTER') ?? null, SPECIAL_ICON_SIZE, -196, 252") &&
    helpSrc.includes('width: 386'),
  'HelpOverlay SCATTER 圖示需緊鄰 Scatter 段落標題左側，不孤立在欄位右界',
);
check(
  helpSrc.includes('findSymbolLibrary') && helpSrc.includes('getFrame(symbol)'),
  'HelpOverlay 賠付表需向 SymbolLibrary 取同一批符號 SpriteFrame',
);
check(
  helpSrc.includes('createDynamicSymbolIcon') && helpSrc.includes('addComponent(Sprite)'),
  'HelpOverlay 賠付表每列需動態建立符號小圖示（Sprite）對照名稱',
);
check(
  helpSrc.includes('sprite.sizeMode = Sprite.SizeMode.CUSTOM') && helpSrc.includes('sprite.spriteFrame = frame'),
  'HelpOverlay 符號小圖示需先設 sizeMode CUSTOM 再指派 spriteFrame，維持長寬比',
);
check(!/fontSize\s*\*\s*4|lineHeight\s*\*\s*4|fontSize\s*\*\s*2\s*\*\s*2/.test(helpSrc), 'HelpOverlay 動態 Label 不可重複加倍（×4）');
const dynamicFontSizes = [...helpSrc.matchAll(/fontSize:\s*(\d+)/g)].map((m) => Number(m[1]));
check(dynamicFontSizes.length > 0 && Math.max(...dynamicFontSizes) <= MAX_LABEL_FONT_SIZE / 2, `HelpOverlay 動態標籤邏輯字級不可超過 ${MAX_LABEL_FONT_SIZE / 2}（加倍後上限 ${MAX_LABEL_FONT_SIZE}）`);
check(dynamicFontSizes.every((s) => ALLOWED_LABEL_LOGICAL_SIZES.has(s)), `HelpOverlay 動態標籤邏輯字級需在統一表 ${[...ALLOWED_LABEL_LOGICAL_SIZES].join('/')}（實際 ${[...new Set(dynamicFontSizes)].join('/')}）`);
const dynamicLineHeights = [...helpSrc.matchAll(/lineHeight:\s*(\d+)/g)].map((m) => Number(m[1]));
check(dynamicLineHeights.length > 0 && Math.max(...dynamicLineHeights) <= 38, 'HelpOverlay 動態標籤邏輯行高不可超過 38（加倍後上限 76）');
const dynamicColors = [...helpSrc.matchAll(/color:\s*THEME\.(\w+)/g)].map((m) => m[1]);
check(dynamicColors.length > 0 && dynamicColors.every((c) => ['textPrimary', 'textSecondary', 'textMuted', 'accent'].includes(c)), `HelpOverlay 動態標籤顏色需用統一文字色票（實際 ${[...new Set(dynamicColors)].join('/')}）`);

// 步驟 3：串假後端、狀態機、符號無文字化與字型子集缺字檢查
const appSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'Slot53App.ts'), 'utf8');
check(appSrc.includes('new Slot53Server'), 'Slot53App 需建立 Slot53Server 假後端');
check(appSrc.includes('.spin('), 'Slot53App 需呼叫後端 spin');
check(appSrc.includes('balanceAfter') && appSrc.includes('lineWins') && appSrc.includes('collectedMoney') && appSrc.includes('scatterWin') && appSrc.includes('totalWin') && appSrc.includes('freeGame'), 'Slot53App 需以後端回應欄位為準');
check(appSrc.includes('getSnapshot'), 'Slot53App 需以 getSnapshot 取得免費遊戲狀態');
check(appSrc.includes('StateMachine'), 'Slot53App 需使用狀態機');
check(appSrc.includes('KeyCode.SPACE'), 'Slot53App 需支援空白鍵開始／跳過');
check(
  appSrc.includes('snapToResult') &&
    appSrc.includes('AnticipationController') &&
    appSrc.includes('syncAnticipation') &&
    appSrc.includes('runAnticipationChain') &&
    appSrc.includes('anticipationMs') &&
    appSrc.includes('anticipationGapMs') &&
    appSrc.includes('clearAnticipationImmediate'),
  'Slot53App 需以 AnticipationController 驅動單欄聚焦期待演出與急停清除',
);
check(
  appSrc.includes('onQuickStop') &&
    appSrc.includes('gridTriggersScatterFreeGame') === false &&
    appSrc.includes('result.freeGame.triggered'),
  'Slot53App 急停需立即結束期待，但觸發流程仍以 result.freeGame.triggered 為準',
);
check(
  !appSrc.includes('setAnticipation') && !appSrc.includes('anticipationExtraMs'),
  'Slot53App 不得殘留舊多位元期待框 API 或 anticipationExtraMs',
);
check(
  appSrc.includes('hurryDelay()') &&
    appSrc.includes('actionGuardUntil') &&
    appSrc.includes('isActionGuarded()') &&
    appSrc.includes('ACTION_GUARD_MS'),
  'Slot53App 急停需加速假後端延遲（hurryDelay）並加入連點防護（避免第二下誤觸下一轉）',
);
const serverSrcForQuick = readFileSync(join(ASSETS, 'scripts', 'server', 'slot53Server.ts'), 'utf8');
check(
  serverSrcForQuick.includes('hurryDelay()') && serverSrcForQuick.includes('pendingDelays'),
  'Slot53Server 需提供 hurryDelay 立即結束 pending 模擬延遲',
);
check(!appSrc.includes('setGrid(result.grid'), 'Slot53App 停輪後不可再 setGrid 替換可見符號（輪帶需自行停在 grid）');
check(
  appSrc.includes('autoNextSpinGapMs') &&
    appSrc.includes('setAutoActive(true)') &&
    appSrc.includes('setAutoActive(false)'),
  'Slot53App 需實作自動模式（依 speedTiers 間隔、切換按鈕狀態、停止條件）',
);
check(
  appSrc.includes('private handleAutoPress()') &&
    appSrc.includes('private stopAutoMode()') &&
    appSrc.includes('private scheduleAutoNext()') &&
    appSrc.includes('this.freeGameActive || this.autoActive'),
  'Slot53App 自動模式需有獨立開關、等待排程與自動期間鎖定下注',
);
const controlSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ControlBar.ts'), 'utf8');
check(
  controlSrc.includes("'停止自動'") && controlSrc.includes("'自動'"),
  'ControlBar 自動鈕文字需顯示 自動／停止自動',
);
const reelQuickSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ReelView.ts'), 'utf8');
check(
  appSrc.includes('startQuickStop') &&
    appSrc.includes('snapToResult') &&
    !appSrc.includes('quickStopMs') &&
    !appSrc.includes('quickStopStaggerMs') &&
    !appSrc.includes('skipToResult'),
  'Slot53App 急停需對照新版 sample 立即落位（不殘留舊短時收輪參數）',
);
const debugPanelSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'DebugPanel.ts'), 'utf8');
check(
  appSrc.includes('new DebugPanel') &&
    appSrc.includes('createDebugPanel') &&
    appSrc.includes('debugMode: debugModeEnabled') &&
    debugPanelSrc.includes('queueScenario') &&
    debugPanelSrc.includes('addCredits') &&
    debugPanelSrc.includes('setSpeedTier') &&
    debugPanelSrc.includes('toggleAuto'),
  'Slot53App 與 DebugPanel 需提供 debug 模式（固定種子、情境佇列、加點、加速／自動切換）',
);
check(
  reelQuickSrc.includes('snapToResult(') &&
    reelQuickSrc.includes('snapColumn(') &&
    reelQuickSrc.includes('clearTransientState') &&
    !reelQuickSrc.includes('QUICK_STOP_EXTRA_TURNS') &&
    !reelQuickSrc.includes('QUICK_STOP_BOUNCE') &&
    !reelQuickSrc.includes('quickPending') &&
    !reelQuickSrc.includes('beginQuickStop') &&
    !reelQuickSrc.includes('skipToResult'),
  'ReelView 急停需對照新版 sample 立即 snap 落位（清掉舊短程收輪／回彈死碼）',
);
const reelSrcForStrip = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ReelView.ts'), 'utf8');
check(reelSrcForStrip.includes('planStop(') && reelSrcForStrip.includes('quickStopPlan('), 'ReelView 停輪與快速停輪需使用 reelStrip 位置映射');
check(
  !reelSrcForStrip.includes('SCATTER 期待') &&
    !reelSrcForStrip.includes('AnticipationBadge') &&
    !reelSrcForStrip.includes('anticipationFrame') &&
    !reelSrcForStrip.includes('anticipation_frame') &&
    !reelSrcForStrip.includes('boldFont') &&
    !reelSrcForStrip.includes("getFrame('SCATTER')"),
  'ReelView 舊矩形框、四角角標、徽章、SCATTER 期待文字與 boldFont 需移除（無殘留）',
);
// ── 免費遊戲報獎畫面（宣告卡／再觸發橫幅）檢查 ─────────────
const fgIntroSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'FreeGameIntro.ts'), 'utf8');
const fgCommonSrc = readFileSync(join(ASSETS, 'scripts', 'common', 'freeGameIntro.ts'), 'utf8');
const controlBarSrcForFg = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ControlBar.ts'), 'utf8');
const symbolViewSrcForFg = readFileSync(join(ASSETS, 'scripts', 'slot53', 'SymbolView.ts'), 'utf8');
const freeGamePanelSrcForFg = readFileSync(join(ASSETS, 'scripts', 'slot53', 'FreeGamePanel.ts'), 'utf8');
check(
  !/addComponent\(Graphics\)|new Graphics|Graphics\.Line/.test(fgIntroSrc) &&
    !/addComponent\(Graphics\)|new Graphics|Graphics\.Line/.test(fgCommonSrc),
  '免費遊戲報獎畫面需全 PNG Sprite，不得使用 Graphics',
);
check(
  fgIntroSrc.includes('convertToNodeSpaceAR') && !fgIntroSrc.includes('-142'),
  '報獎卡需對齊盤面中央並由節點座標動態換算，不可寫死像素',
);
{
  const layerNum = (key) => {
    const m = fgCommonSrc.match(new RegExp(`${key}:\\s*(\\d+)`));
    return m ? Number(m[1]) : NaN;
  };
  check(
    layerNum('card') > layerNum('scatter') &&
      layerNum('scatter') > layerNum('scatterGlow') &&
      layerNum('scatterGlow') > layerNum('dim') &&
      layerNum('scatter') > layerNum('dim') &&
      layerNum('trail') > layerNum('scatter') &&
      layerNum('disc') > layerNum('trail') &&
      layerNum('card') > layerNum('disc') &&
      layerNum('cardDetail') > layerNum('card') &&
      layerNum('cardText') > layerNum('cardDetail') &&
      layerNum('sweep') > layerNum('cardText') &&
      layerNum('goldDot') > layerNum('card') &&
      layerNum('skipButton') > layerNum('dim'),
    '報獎層級需為 盤面/一般符號 → 暗角 → 高亮SCATTER（含外暈）→ 星軌 → 星盤 → 宣告卡(490) → 細節(491) → 文字(500) → 掃光/星塵/金點（最上層）',
  );
}
check(
  symbolViewSrcForFg.includes('FREE_GAME_LAYERS.scatter') &&
    symbolViewSrcForFg.includes('setRewardElevated(') &&
    reelSrcForStrip.includes('presentFreeGameScatters(') &&
    reelSrcForStrip.includes('setRewardElevated(') &&
    fgIntroSrc.includes('presentFreeGameScatters(opts.scatterCells)'),
  '高亮 SCATTER 需提升至暗角之上（≤1.08 脈動）並由 ReelView 依命中格設定',
);
for (const fgName of [
  'fg_card_bg',
  'fg_card_border',
  'fg_corner',
  'fg_gold_line',
  'fg_star_disc',
  'fg_vignette',
  'fg_stardust',
  'fg_star_trail',
  'fg_sweep',
  'fg_gold_dot',
  'fg_capsule',
]) {
  check(
    existsSync(join(ASSETS, 'textures', 'slot53', 'ui', `${fgName}.png`)) &&
      existsSync(join(ASSETS, 'textures', 'slot53', 'ui', `${fgName}.png.meta`)),
    `缺少免費遊戲報獎 PNG 資產：${fgName}.png／.meta`,
  );
}
if (sceneDoc) {
  const reelFrameId = findChildByName(sceneDoc, 1, 'ReelFrame');
  const reelViewId = findChildByName(sceneDoc, 1, 'ReelView');
  const cardId = getPath(sceneDoc, 1, ['Canvas', 'FreeGameIntro', 'Card']);
  if (reelFrameId !== null && reelViewId !== null && cardId !== null) {
    const framePos = sceneDoc[reelFrameId]._lpos;
    const viewPos = sceneDoc[reelViewId]._lpos;
    const cardPos = sceneDoc[cardId]._lpos;
    check(
      cardPos.x === framePos.x && cardPos.y === framePos.y && cardPos.x === viewPos.x && cardPos.y === viewPos.y,
      '報獎卡靜態位置需對齊盤面框中央（與 ReelFrame／ReelView 同座標）',
    );
  }
  const numberId = getPath(sceneDoc, 1, ['Canvas', 'FreeGameIntro', 'Card', 'CountNumber']);
  const suffixId = getPath(sceneDoc, 1, ['Canvas', 'FreeGameIntro', 'Card', 'CountSuffix']);
  if (numberId !== null && suffixId !== null) {
    const numLabel = sceneDoc[componentOfType(sceneDoc, numberId, 'cc.Label')];
    const sufLabel = sceneDoc[componentOfType(sceneDoc, suffixId, 'cc.Label')];
    check(numberId !== suffixId, '次數數字需為獨立節點（與「次免費旋轉」分開）');
    check(
      numLabel && sufLabel && numLabel._fontSize === sufLabel._fontSize * 3,
      '次數數字字級需約為內文 3 倍（獨立放大）',
    );
  }
}
check(
  fgIntroSrc.includes('freeGamePayoutPillText(opts.scatterWin)') &&
    fgCommonSrc.includes("typeof scatterWin !== 'number'") &&
    !fgCommonSrc.includes('totalWin'),
  '觸發派彩膠囊只讀後端 scatterWin（純 SCATTER 派彩），0／缺欄位隱藏，不得以 totalWin 頂替',
);
check(
  appSrc.includes('showFreeGameIntro') &&
    appSrc.includes('showFreeGameRetrigger') &&
    appSrc.includes("hasOwnProperty.call(result, 'scatterWin')") &&
    appSrc.includes('await this.showFreeGameRetrigger(') &&
    !appSrc.includes('再觸發！剩餘'),
  '免費遊戲觸發／再觸發需改走新報獎宣告卡與輕量橫幅（移除舊 toast）',
);
check(
  fgIntroSrc.includes('showRetrigger(') &&
    fgIntroSrc.includes('freeGameRetriggerText(remaining)') &&
    fgCommonSrc.includes('次免費旋轉') &&
    fgIntroSrc.includes('retriggerBanner') &&
    fgIntroSrc.includes('hideDialogParts()'),
  '再觸發橫幅需顯示「+N 次免費旋轉」，無星軌／金點',
);
check(
  fgIntroSrc.includes('TOUCH_END') &&
    fgIntroSrc.includes('press()') &&
    fgCommonSrc.includes('lastPressFrame === this.frame') &&
    appSrc.includes('this.freeGameIntro?.isDialogActive()') &&
    appSrc.includes('this.freeGameIntro?.isRetriggerActive()') &&
    appSrc.includes('this.freeGameIntro.press()'),
  '全畫面點擊層與跳過鈕／空白鍵需共用同一入口且同幀只觸發一次；再觸發期間忽略',
);
check(
  appSrc.includes('autoClose: this.autoActive') &&
    fgCommonSrc.includes('triggerBannerMs') &&
    fgCommonSrc.includes('FG_AUTO_CLOSE_FALLBACK_MS'),
  '自動模式報獎關閉需沿用既有秒數（缺值退回 1200/900/600ms），自落定待機起算',
);
check(
  controlBarSrcForFg.includes('setSkipElevated(') &&
    controlBarSrcForFg.includes('fgSkipButtonSortingOrder(false') &&
    appSrc.includes('setSkipElevated(true)') &&
    appSrc.includes('setSkipElevated(false)'),
  '跳過鈕需提至遮罩上保持可辨識，退場恢復原層級',
);
check(
  appSrc.includes('setRoundWinHiddenForIntro(true)') &&
    appSrc.includes('setRoundWinHiddenForIntro(false)') &&
    appSrc.includes('hideRoundWinForIntro(') &&
    appSrc.includes('restoreRoundWinFromIntro(') &&
    !appSrc
      .slice(appSrc.indexOf('private async showFreeGameRetrigger'), appSrc.indexOf('private setRoundWinHiddenForIntro'))
      .includes('setRoundWinHiddenForIntro'),
  '報獎期間僅隱藏盤面下方「本局贏分」不動計算，退場恢復；再觸發期間不隱藏',
);
const guardCalls = (appSrc.match(/fgActionGuardUntil\(Date\.now\(\)\)/g) || []).length;
check(guardCalls >= 2, '退場交接下一轉與再觸發橫幅結束需設 ACTION_GUARD 防誤觸');
check(
  fgIntroSrc.includes('clearPools()') &&
    fgIntroSrc.includes('removeAllChildren()') &&
    fgIntroSrc.includes('destroy()') &&
    fgIntroSrc.includes('FREE_GAME_LAYERS.trail') &&
    fgIntroSrc.includes('FREE_GAME_LAYERS.stardust') &&
    fgIntroSrc.includes('FREE_GAME_LAYERS.goldDot'),
  '星軌／星塵／金點需動態建立並於退場清物件池，無殘留',
);
check(
  freeGamePanelSrcForFg.includes('pulseRemaining(') &&
    fgIntroSrc.includes('pulseRemaining()') &&
    fgIntroSrc.includes('convertToNodeSpaceAR(labelNode.worldPosition)'),
  '金點需飛向右側剩餘次數格（座標由節點動態計算）並觸發暖金脈衝',
);
// ── UI 更新時機（防劇透）結構檢查 ─────────────
const displayModelSrc = readFileSync(join(ASSETS, 'scripts', 'common', 'slot53Display.ts'), 'utf8');
const endSrcForTiming = readFileSync(join(ASSETS, 'scripts', 'slot53', 'FreeGameEnd.ts'), 'utf8');
const pkgSrcForTiming = readFileSync(join(ROOT, 'package.json'), 'utf8');
check(
  fgIntroSrc.includes('onGoldDotArrived?: () => void') &&
    fgIntroSrc.includes('this.goldDotCallback = opts.onGoldDotArrived ?? null') &&
    fgIntroSrc.includes('const cb = this.goldDotCallback') &&
    fgIntroSrc.includes('pendingGoldDot?.()') &&
    fgIntroSrc.includes('this.goldDotCallback = null;'),
  '報獎卡退場金點抵達需掛接面板更新回呼，且 callback 觸發一次後清除',
);
check(
  endSrcForTiming.includes('onExit?: () => void') &&
    endSrcForTiming.includes('this.exitCallback = opts.onExit ?? null') &&
    endSrcForTiming.includes('const exitCb = this.exitCallback') &&
    endSrcForTiming.includes('exitCb?.()'),
  '結算卡退出完成需掛接面板清空回呼（不影響視覺互動）',
);
check(
  appSrc.includes("import { Slot53DisplayModel } from '../common/slot53Display'") &&
    appSrc.includes('this.displayModel.onResponse({') &&
    appSrc.includes('this.displayModel.applyPayoutEnd()') &&
    appSrc.includes('this.displayModel.onTriggerPanelShown()') &&
    appSrc.includes('onGoldDotArrived: () => this.handleGoldDotArrived()') &&
    appSrc.includes('onExit: () => this.handleSettlementExit()') &&
    appSrc.includes('this.displayModel.onRetriggerBannerShown()') &&
    appSrc.includes('this.displayModel.onMoneyCoinArrived()') &&
    appSrc.includes('this.displayModel.onSettlementExit()') &&
    appSrc.includes('this.displayModel.flushFinalForSkip()') &&
    appSrc.includes('this.displayModel.tick(dt * 1000)') &&
    !appSrc.includes('updateFreeGamePanel'),
  'Slot53App 需以顯示時序模型分離狀態層／UI 顯示層，回應不即時更新劇透欄位',
);
check(
  displayModelSrc.includes('onResponse(input: SpinResponseInput): void') &&
    displayModelSrc.includes('回應到達：只即時寫入狀態層，不改任何 UI 顯示值') &&
    displayModelSrc.includes('onMoneyCoinArrived') &&
    displayModelSrc.includes('onRetriggerBannerShown') &&
    displayModelSrc.includes('flushFinalForSkip') &&
    displayModelSrc.includes('onSettlementExit') &&
    displayModelSrc.includes('MAX_FREE_MULTIPLIER') &&
    displayModelSrc.includes('UI_PROGRESS_FULL_HOLD_MS'),
  '顯示時序模型需含回應防劇透、星幣進度、再觸發、跳過 flush、結算清空與封頂處理',
);
check(
  freeGamePanelSrcForFg.includes('Math.min(MULTIPLIER_UPGRADE_PROGRESS, Math.floor(info.progress))') &&
    !freeGamePanelSrcForFg.includes('Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, Math.floor(info.progress))'),
  '免費面板收集進度需允許 6/6 滿格顯示',
);
check(
  pkgSrcForTiming.includes('tests/displayTiming.test.ts'),
  'npm test 需納入 UI 更新時序（displayTiming）測試',
);
// 版面／亮度調整：底板 alpha 0.95、命中 SCATTER 統一外暈（複用 fx_particle_cyan）、星軌透明度微調
{
  const genAssetsSrc = readFileSync(join(ROOT, 'tools', 'generate-assets.mjs'), 'utf8');
  check(
    genAssetsSrc.includes("hex('#0C1838', 0.95)"),
    '報獎底板不透明度需調高至 0.95（壓住中央 SCATTER 干擾、仍保留些微星盤層次）',
  );
  check(
    symbolViewSrcForFg.includes('rewardGlowFrame') &&
      symbolViewSrcForFg.includes('RewardGlow') &&
      symbolViewSrcForFg.includes('FREE_GAME_LAYERS.scatterGlow') &&
      symbolViewSrcForFg.includes("spriteFrame = this.rewardGlowFrame"),
    '命中 SCATTER 需統一加上外暈子節點（複用既有光暈 PNG framefield rewardGlowFrame，層級高於暗角低於 SCATTER 圖示）',
  );
  check(
    fgIntroSrc.includes('TRAIL_ALPHA = 1') && fgIntroSrc.includes('alpha * TRAIL_ALPHA'),
    '星軌透明度需微調為 TRAIL_ALPHA（清楚可見卡片外緣到 SCATTER 段）',
  );
  check(
    fgCommonSrc.includes('FG_CARD_HALF_W = 280') &&
      fgCommonSrc.includes('FG_CARD_HALF_H = 190') &&
      fgCommonSrc.includes('cardEdge'),
    '星軌需由宣告卡外緣（280×190）畫到各 SCATTER，卡片內命中格不畫線',
  );
}
check(
  existsSync(join(ROOT, 'tests', 'freeGameIntro.test.ts')) &&
    readFileSync(join(ROOT, 'package.json'), 'utf8').includes('tests/freeGameIntro.test.ts'),
  '缺少免費遊戲報獎測試 tests/freeGameIntro.test.ts 或未納入 npm test',
);

// ── 程序化音效（步驟 5）結構檢查：無外部音檔、WebAudio 合成、開關與旁路掛接 ──
const audioCommonSrc = readFileSync(join(ASSETS, 'scripts', 'common', 'slot53Audio.ts'), 'utf8');
const audioServiceSrc = readFileSync(join(ASSETS, 'scripts', 'slot53', 'Slot53Audio.ts'), 'utf8');
const controlBarSrcForAudio = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ControlBar.ts'), 'utf8');
const reelSrcForAudio = readFileSync(join(ASSETS, 'scripts', 'slot53', 'ReelView.ts'), 'utf8');
const pkgSrcForAudio = readFileSync(join(ROOT, 'package.json'), 'utf8');
{
  const externalAudioFiles = walk(ASSETS).filter((file) => /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file));
  check(
    externalAudioFiles.length === 0,
    `不得新增外部音檔（發現 ${externalAudioFiles.map(rel).join(', ')}）`,
  );
  check(
    !/(\.mp3|\.wav|\.ogg|\.m4a|\.aac|\.flac|\.opus)['"`]/i.test(`${audioCommonSrc}\n${audioServiceSrc}\n${appSrc}`),
    '音效程式不得引用外部音檔',
  );
  check(
    !/from\s+['"](?!\.)/.test(audioCommonSrc) &&
      !/from\s+['"](?!\.)/.test(audioServiceSrc) &&
      !/require\(/.test(`${audioCommonSrc}\n${audioServiceSrc}`),
    '音效模組不得載入第三方音效庫（僅相對匯入）',
  );
  check(
    audioServiceSrc.includes('AudioContext') &&
      audioServiceSrc.includes('webkitAudioContext') &&
      audioServiceSrc.includes('createOscillator') &&
      audioServiceSrc.includes('createGain') &&
      audioServiceSrc.includes('createDynamicsCompressor') &&
      audioServiceSrc.includes('MASTER_GAIN_CAP') &&
      audioServiceSrc.includes('linearRampToValueAtTime') &&
      audioServiceSrc.includes('disconnect()'),
    '音效需為 WebAudio 程序化合成並具 master GainNode 上限＋DynamicsCompressor 限幅',
  );
  check(
    audioCommonSrc.includes('export const MAX_AUDIO_VOICES') &&
      audioCommonSrc.includes('export const STOP_FADE_MIN_MS = 5') &&
      audioCommonSrc.includes('export const STOP_FADE_MAX_MS = 20') &&
      audioCommonSrc.includes('SOUND_SPECS') &&
      audioCommonSrc.includes('cooldownMs') &&
      audioCommonSrc.includes('critical?: boolean') &&
      audioCommonSrc.includes('if (!this.enabled || !this.unlocked || this.backgrounded)') &&
      audioCommonSrc.includes('stopAnticipation') &&
      audioCommonSrc.includes('stopAll') &&
      audioCommonSrc.includes('setBackgrounded'),
    '音效控制需含同類 cooldown、voice cap、關鍵單次音保護、解鎖前丟棄、停止清理與背景停持續音',
  );
  check(
    audioCommonSrc.includes("export const SLOT53_SOUND_STORAGE_KEY = 'slot53.sound'") &&
      audioCommonSrc.includes('detectStorage') &&
      audioCommonSrc.includes('SoundPreferenceStore') &&
      audioCommonSrc.includes("raw !== '0'") &&
      controlBarSrcForAudio.includes('SoundPreferenceStore') &&
      controlBarSrcForAudio.includes('detectStorage') &&
      controlBarSrcForAudio.includes('this.soundStore?.write(this.soundOn)') &&
      !controlBarSrcForAudio.includes('SOUND_STORAGE_KEY'),
    '音效開關需接既有按鈕、localStorage feature detect＋try/catch 降級記憶體、異常值預設開且 key 不撞既有',
  );
  check(
    appSrc.includes("import { Slot53AudioService } from './Slot53Audio'") &&
      appSrc.includes('this.audio.setInitialEnabled(this.controlBar?.isSoundOn() ?? true)') &&
      appSrc.includes('this.audio.attachLifecycle()') &&
      appSrc.includes('this.audio.dispose()') &&
      appSrc.includes('onButtonClick: () =>') &&
      appSrc.includes('onSoundChange: (on) =>') &&
      appSrc.includes('this.audio.onUserGesture()') &&
      appSrc.includes('this.audio.spinStart()') &&
      appSrc.includes('this.audio.reelStop(') &&
      appSrc.includes('this.audio.reelQuickStop()') &&
      appSrc.includes('this.audio.startAnticipation(') &&
      appSrc.includes('this.audio.stopAnticipation()') &&
      appSrc.includes('this.audio.finishAnticipation()') &&
      appSrc.includes('this.audio.lineCountTick(') &&
      appSrc.includes('this.audio.settlementCountTick(') &&
      appSrc.includes('this.audio.coinArrive()') &&
      appSrc.includes('this.audio.bigWin(') &&
      appSrc.includes('this.audio.reelsStopped(') &&
      appSrc.includes('this.audio.freeGameIntro()') &&
      appSrc.includes('this.audio.goldDotArrive()') &&
      appSrc.includes('this.audio.retriggerBanner()') &&
      appSrc.includes('this.audio.multiplierUpgrade()') &&
      appSrc.includes('this.audio.onSpinResponse()') &&
      appSrc.includes('this.audio.stopAll()'),
    'Slot53App 需在既有演出入口旁路掛接全部音效事件，且回應到達不播音',
  );
  check(
    controlBarSrcForAudio.includes('onButtonClick?: () => void') &&
      controlBarSrcForAudio.includes('!this.locked && !this.busy && !this.atMin') &&
      controlBarSrcForAudio.includes('!this.locked && !this.busy && !this.atMax') &&
      controlBarSrcForAudio.includes('this.handlers?.onButtonClick?.()') &&
      controlBarSrcForAudio.includes('this.handlers?.onSoundChange?.(this.soundOn);'),
    '按鈕點擊音需只在實際可點（未被點擊層擋住／未鎖定／未禁用）時觸發',
  );
  check(
    reelSrcForAudio.includes('setColumnStopCallback(') &&
      reelSrcForAudio.includes('this.columnStopCallback?.(col, st.finalCells)') &&
      (reelSrcForAudio.match(/columnStopCallback\?\.\(/g) || []).length === 1 &&
      fgIntroSrc.includes('onCardShown?: () => void') &&
      fgIntroSrc.includes('opts.onCardShown?.()') &&
      endSrcForTiming.includes('onCountUpTick?: () => void') &&
      endSrcForTiming.includes('this.countUpTickCallback?.()'),
    '停輪／報獎卡彈出／結算 count-up 需提供音效旁路回呼，不改既有演出流程',
  );
  check(
    appSrc.includes('onCardShown: () => this.audio.freeGameIntro()') &&
      appSrc.includes('onCountUpTick: () => this.audio.settlementCountTick(result.freeGame.totalWin)') &&
      appSrc.includes('this.audio.reelStop(cells.some((cell) => cell.symbol === \'SCATTER\'))') &&
      appSrc.includes('this.audio.reelsStopped(result.freeGame.triggered || result.freeGame.retriggered)') &&
      appSrc.includes('this.audio.goldDotArrive()') &&
      appSrc.includes('this.audio.retriggerBanner()') &&
      appSrc.includes('this.audio.multiplierUpgrade()') &&
      appSrc.includes('this.audio.bigWin(title === \'MEGA WIN\')') &&
      appSrc.includes('this.audio.spinStart()') &&
      appSrc.includes('this.audio.settlementCountTick(result.freeGame.totalWin)'),
    '音效事件需掛在既有演出入口：停輪（SCATTER 升調）、金點抵達、再觸發、倍率實際更新、大獎門檻、免費觸發與報獎入場錯開',
  );
  {
    const quickStopIdx = appSrc.indexOf('if (state === \'REQUESTING\' || state === \'SPINNING\')');
    const skipAllIdx = appSrc.indexOf('this.audio.stopAll();');
    const quickStopSection = appSrc.slice(quickStopIdx, appSrc.indexOf('return;', quickStopIdx));
    check(
      quickStopIdx >= 0 &&
        skipAllIdx > quickStopIdx &&
        !quickStopSection.includes('this.audio.stopAll()') &&
        appSrc.includes('this.audio.stopAnticipation();\n    this.audio.reelQuickStop();'),
      '急停只停期待音並合併單次停輪音；跳過/中斷才 stopAll',
    );
  }
  check(
    audioServiceSrc.includes('ensureContext()') &&
      audioServiceSrc.includes('if (!this.controller.isEnabled())') &&
      audioServiceSrc.includes('this.controller.setUnlocked(true)') &&
      audioServiceSrc.includes('.catch(() =>') &&
      audioServiceSrc.includes("win.addEventListener('pointerdown', gesture, true)") &&
      audioServiceSrc.includes("doc.addEventListener('visibilitychange', onVisibility)") &&
      audioServiceSrc.includes('this.controller.setBackgrounded(hidden)'),
    '首次互動才建立／恢復 AudioContext、resume catch 靜默、visibilitychange 停持續音',
  );
  check(
    existsSync(join(ROOT, 'tests', 'audio.test.ts')) &&
      pkgSrcForAudio.includes('tests/audio.test.ts') &&
      audioCommonSrc.includes('onSpinResponse(): void'),
    'npm test 需納入音效測試 tests/audio.test.ts',
  );
}

for (const name of readdirSync(join(ASSETS, 'scripts', 'server'))) {
  if (!name.endsWith('.ts')) {
    continue;
  }
  const src = readFileSync(join(ASSETS, 'scripts', 'server', name), 'utf8');
  check(!/from\s+['"]cc['"]/.test(src), `server/${name} 不可 import cc`);
}

const charsetPath = join(ROOT, 'tools', 'font-charset.txt');
if (check(existsSync(charsetPath), '缺少 tools/font-charset.txt')) {
  const charset = new Set(readFileSync(charsetPath, 'utf8').trim());
  const missing = new Set();
  for (const file of filesToCheck) {
    const doc = docs[file];
    if (!doc) {
      continue;
    }
    for (const obj of doc) {
      if (obj && obj.__type__ === 'cc.Label' && typeof obj._string === 'string') {
        for (const ch of obj._string) {
          if (!/\s/.test(ch) && !charset.has(ch)) {
            missing.add(ch);
          }
        }
      }
    }
  }
  for (const name of readdirSync(join(ASSETS, 'scripts', 'slot53'))) {
    if (!name.endsWith('.ts')) {
      continue;
    }
    const text = readFileSync(join(ASSETS, 'scripts', 'slot53', name), 'utf8');
    for (const ch of text) {
      if (!/\s/.test(ch) && !charset.has(ch)) {
        missing.add(ch);
      }
    }
  }
  check(missing.size === 0, `字型子集缺字: ${[...missing].join('')}（請擴充 tools/font-charset.txt 並重跑 node tools/build-fonts.mjs）`);
}

// Sorting2D 覆蓋率與順序
const PREFAB_SORTING = {
  Symbol: { Icon: 200, AmountLabel: 300, SpecialLabel: 300 },
  TopBar: {
    Bg: 100,
    Title: 300,
    TitleEn: 300,
    BalanceCard: 100,
    'BalanceCard/Name': 300,
    'BalanceCard/Value': 300,
    BetCard: 100,
    'BetCard/Name': 300,
    'BetCard/Value': 300,
    WinCard: 100,
    'WinCard/Name': 300,
    'WinCard/Value': 300,
  },
  ControlBar: {
    Bg: 100,
    BetMinus: 100,
    'BetMinus/Label': 300,
    BetPill: 100,
    'BetPill/Caption': 300,
    'BetPill/Value': 300,
    BetPlus: 100,
    'BetPlus/Label': 300,
    StartButton: 100,
    'StartButton/Label': 300,
    AutoButton: 100,
    'AutoButton/Label': 300,
    SpeedButton: 100,
    'SpeedButton/Label': 300,
    SoundButton: 100,
    'SoundButton/Label': 300,
    HelpButton: 100,
    'HelpButton/Label': 300,
  },
  FreeGamePanel: {
    Bg: 100,
    Title: 300,
    RemainingName: 300,
    RemainingValue: 300,
    MultiplierName: 300,
    MultiplierValue: 300,
    TotalWinName: 300,
    TotalWinValue: 300,
    ProgressLabel: 300,
    ProgressBar: 130,
    'ProgressBar/ProgressFill': 131,
    Note: 300,
  },
  HelpOverlay: {
    Mask: 400,
    Panel: 410,
    'Panel/Title': 420,
    'Panel/CloseButton': 415,
    'Panel/CloseButton/Label': 425,
  },
};

function checkSortingScope(file, doc, rootId, expectedMap) {
  const fileLabel = rel(file);
  const pathByNode = new Map();
  collectPaths(doc, rootId, '', pathByNode);
  let rendererCount = 0;
  let sortingCountInScope = 0;
  for (let i = 0; i < doc.length; i += 1) {
    const comp = doc[i];
    if (comp && comp.__type__ === 'cc.Sorting2D') {
      const nodePath = pathByNode.get(comp.node.__id__);
      if (nodePath !== undefined) {
        sortingCountInScope += 1;
      }
      check(comp._sortingLayer === 0, `${fileLabel}: Sorting2D @${i} sortingLayer 應為 0（default）`);
    }
  }
  for (const [nodeId, nodePath] of pathByNode.entries()) {
    const node = doc[nodeId];
    const hasSprite = componentOfType(doc, nodeId, 'cc.Sprite') !== null;
    const hasLabel = componentOfType(doc, nodeId, 'cc.Label') !== null;
    if (!hasSprite && !hasLabel) {
      continue;
    }
    rendererCount += 1;
    const expectedOrder = expectedMap[nodePath];
    if (!check(expectedOrder !== undefined, `${fileLabel}: 未在排序規格表內的節點 ${nodePath}`)) {
      continue;
    }
    const sortingIds = node._components.map((c) => c.__id__).filter((id) => doc[id] && doc[id].__type__ === 'cc.Sorting2D');
    check(sortingIds.length === 1, `${fileLabel}: ${nodePath} 應有且僅有 1 個 Sorting2D（實際 ${sortingIds.length}）`);
    if (sortingIds.length === 1) {
      const sorting = doc[sortingIds[0]];
      check(sorting._sortingOrder === expectedOrder, `${fileLabel}: ${nodePath} sortingOrder 應為 ${expectedOrder}（實際 ${sorting._sortingOrder}）`);
    }
  }
  check(sortingCountInScope === rendererCount, `${fileLabel}: Sorting2D 覆蓋率 ${sortingCountInScope}/${rendererCount}，應全部覆蓋`);
  return { rendererCount, sortingCount: sortingCountInScope };
}

let sortingRenderersTotal = 0;
let sortingComponentsTotal = 0;
for (const name of PREFAB_NAMES) {
  const file = join(PREFAB_DIR, `${name}.prefab`);
  const doc = docs[file];
  if (doc) {
    const r = checkSortingScope(file, doc, 1, PREFAB_SORTING[name]);
    sortingRenderersTotal += r.rendererCount;
    sortingComponentsTotal += r.sortingCount;
  }
}
if (sceneDoc) {
  const canvasId = findChildByName(sceneDoc, 1, 'Canvas');
  const sceneSorting = {
    Background: 0,
    ReelFrame: 100,
    LineWinLabel: 360,
    'Sidebar/BetInfoCard': 100,
    'Sidebar/BetInfoCard/Title': 300,
    'Sidebar/BetInfoCard/BetName': 300,
    'Sidebar/BetInfoCard/BetValue': 300,
    'Sidebar/BetInfoCard/LineName': 300,
    'Sidebar/BetInfoCard/LineValue': 300,
    'Sidebar/BetInfoCard/LinesName': 300,
    'Sidebar/BetInfoCard/LinesValue': 300,
    'Sidebar/BetInfoCard/Note': 300,
    Toast: 355,
    'Toast/Label': 360,
    'BannerOverlay/Mask': 430,
    'BannerOverlay/Title': 440,
    'BannerOverlay/Amount': 441,
    'BannerOverlay/Hint': 442,
    'FreeGameIntro/Dim': 450,
    'FreeGameIntro/StarDisc': 480,
    'FreeGameIntro/Card/Bg': 490,
    // 報獎靜態層 491/492/493 合併為 491（同 sortingLayer／同 UI atlas／同材質與 BlendMode）
    'FreeGameIntro/Card/Border': 491,
    'FreeGameIntro/Card/CornerTL': 491,
    'FreeGameIntro/Card/CornerTR': 491,
    'FreeGameIntro/Card/CornerBL': 491,
    'FreeGameIntro/Card/CornerBR': 491,
    'FreeGameIntro/Card/LeftLine': 491,
    'FreeGameIntro/Card/RightLine': 491,
    'FreeGameIntro/Card/Eyebrow': 500,
    'FreeGameIntro/Card/Title': 500,
    'FreeGameIntro/Card/CountNumber': 500,
    'FreeGameIntro/Card/CountSuffix': 500,
    'FreeGameIntro/Card/RuleText': 500,
    'FreeGameIntro/Card/PayoutPill/Bg': 491,
    'FreeGameIntro/Card/PayoutPill/Label': 500,
    'FreeGameIntro/Card/HintPill/Bg': 491,
    'FreeGameIntro/Card/HintPill/Label': 500,
    'FreeGameIntro/Sweep': 515,
    'FreeGameIntro/RetriggerBanner/Bg': 490,
    'FreeGameIntro/RetriggerBanner/Label': 500,
    // 免費遊戲結束結算卡：沿用報獎卡已合併 order 值（不新增切細、與報獎互斥顯示）
    'FreeGameEnd/Dim': 450,
    'FreeGameEnd/StarDisc': 480,
    'FreeGameEnd/Card/Bg': 490,
    'FreeGameEnd/Card/Border': 491,
    'FreeGameEnd/Card/CornerTL': 491,
    'FreeGameEnd/Card/CornerTR': 491,
    'FreeGameEnd/Card/CornerBL': 491,
    'FreeGameEnd/Card/CornerBR': 491,
    'FreeGameEnd/Card/LeftLine': 491,
    'FreeGameEnd/Card/RightLine': 491,
    'FreeGameEnd/Card/Eyebrow': 500,
    'FreeGameEnd/Card/Title': 500,
    'FreeGameEnd/Card/AmountNumber': 500,
    'FreeGameEnd/Card/StatsText': 500,
    'FreeGameEnd/Card/HintPill/Bg': 491,
    'FreeGameEnd/Card/HintPill/Label': 500,
    'FreeGameEnd/Card/Sweep': 515,
  };
  for (const [prefabName, prefix] of [
    ['TopBar', 'TopBar'],
    ['ControlBar', 'ControlBar'],
    ['FreeGamePanel', 'Sidebar/FreeGamePanel'],
    ['HelpOverlay', 'HelpOverlay'],
  ]) {
    for (const [p, order] of Object.entries(PREFAB_SORTING[prefabName])) {
      sceneSorting[`${prefix}/${p}`] = order;
    }
  }
  if (canvasId !== null) {
    const r = checkSortingScope(SCENE_PATH, sceneDoc, canvasId, sceneSorting);
    sortingRenderersTotal += r.rendererCount;
    sortingComponentsTotal += r.sortingCount;
  }

  // ── 報獎靜態層 491/492/493 合批斷言（=== 491、同 order 遍歷順序、同 atlas/材質/blend）──
  {
    const fgId = canvasId !== null ? getPath(sceneDoc, canvasId, ['FreeGameIntro']) : null;
    const fgTag = '報獎靜態層合批';
    if (fgId !== null) {
      const expected491 = [
        'Card/Border',
        'Card/CornerTL',
        'Card/CornerTR',
        'Card/CornerBL',
        'Card/CornerBR',
        'Card/LeftLine',
        'Card/RightLine',
        'Card/PayoutPill/Bg',
        'Card/HintPill/Bg',
      ];
      const sortingOf = (id) => {
        const sid = componentOfType(sceneDoc, id, 'cc.Sorting2D');
        return sid !== null ? sceneDoc[sid] : null;
      };
      const orderOf = (id) => {
        const s = sortingOf(id);
        return s !== null ? s._sortingOrder : null;
      };
      const walkRenderers = (id, base, out) => {
        const node = sceneDoc[id];
        const p = id === fgId ? '' : base ? `${base}/${node._name}` : node._name;
        if (componentOfType(sceneDoc, id, 'cc.Sprite') !== null || componentOfType(sceneDoc, id, 'cc.Label') !== null) {
          out.push({ path: p, id, order: orderOf(id) });
        }
        for (const childId of nodeChildren(sceneDoc, id)) {
          walkRenderers(childId, p, out);
        }
      };
      const renderers = [];
      walkRenderers(fgId, '', renderers);
      const paths491 = renderers.filter((r) => r.order === 491).map((r) => r.path);
      check(
        paths491.length === expected491.length && paths491.every((p, i) => p === expected491[i]),
        `${fgTag}: 491 層需為 ${expected491.join(' → ')}（實際 ${paths491.join(' → ')}）`,
      );
      // 全檔案不得殘留原 492／493 order（若有未納入合併的節點需保留並回報）
      const strayOrders = [];
      for (const [file, doc] of Object.entries(docs)) {
        if (!doc) {
          continue;
        }
        for (let i = 0; i < doc.length; i += 1) {
          const comp = doc[i];
          if (comp && comp.__type__ === 'cc.Sorting2D' && (comp._sortingOrder === 492 || comp._sortingOrder === 493)) {
            strayOrders.push(`${rel(file)}@${i}:${comp._sortingOrder}`);
          }
        }
      }
      check(strayOrders.length === 0, `${fgTag}: 仍有殘留 492／493 order（${strayOrders.join(', ')}）`);
      // 同 sortingLayer、同 UI atlas 資料夾、同材質（default）與 BlendMode
      const uiTexDir = join(ASSETS, 'textures', 'slot53', 'ui');
      const seenAtlasDirs = new Set();
      for (const r of renderers.filter((x) => x.order === 491)) {
        const s = sortingOf(r.id);
        check(s && s._sortingLayer === 0, `${fgTag}: ${r.path} sortingLayer 應為 0`);
        const spId = componentOfType(sceneDoc, r.id, 'cc.Sprite');
        const sp = spId !== null ? sceneDoc[spId] : null;
        check(!!sp, `${fgTag}: ${r.path} 需為 Sprite（無字型貼圖穿插）`);
        if (sp) {
          check(
            sp._customMaterial === null && sp._srcBlendFactor === 2 && sp._dstBlendFactor === 4,
            `${fgTag}: ${r.path} 需同為預設材質與 BlendMode（src ${sp._srcBlendFactor} / dst ${sp._dstBlendFactor}）`,
          );
          const frameUuid = sp._spriteFrame ? sp._spriteFrame.__uuid__ : null;
          const resolved = frameUuid ? resolveUuid(frameUuid) : null;
          if (check(!!resolved, `${fgTag}: ${r.path} 缺少 SpriteFrame 參照`)) {
            const metaDir = dirname(resolved.entry.path);
            seenAtlasDirs.add(metaDir);
            check(
              metaDir === uiTexDir && existsSync(ATLAS_PAC_PATH),
              `${fgTag}: ${r.path} 需使用 UI atlas（slot53-all.pac）貼圖`,
            );
          }
        }
      }
      check(seenAtlasDirs.size === 1, `${fgTag}: 491 層需全數落在同一個 atlas（實際 ${[...seenAtlasDirs].join(', ')}）`);
      // 排序後繪製順序中 491 群組連續，不被其他 order／Mask／字型貼圖／不同材質穿插
      const sorted = [...renderers].sort((a, b) => {
        if (a.order !== b.order) {
          return (a.order ?? 0) - (b.order ?? 0);
        }
        return renderers.indexOf(a) - renderers.indexOf(b);
      });
      const first491 = sorted.findIndex((r) => r.order === 491);
      const run491 = sorted.slice(first491, first491 + expected491.length);
      check(
        first491 >= 0 && run491.every((r) => r.order === 491),
        `${fgTag}: 491 群組在排序後繪製順序中需連續（中間不可穿插其他 order／字型貼圖／不同材質）`,
      );
      // 跨群組關鍵遮擋維持嚴格 >
      const orderAt = (path) => orderOf(getPath(sceneDoc, fgId, path));
      check(
        orderAt(['Card', 'Bg']) < orderAt(['Card', 'Border']) &&
          orderAt(['Card', 'Border']) < orderAt(['Card', 'Eyebrow']) &&
          orderAt(['Dim']) < orderAt(['Card', 'Border']) &&
          orderAt(['StarDisc']) < orderAt(['Card', 'Bg']),
        `${fgTag}: 跨群組關鍵遮擋需維持嚴格 >（Dim 450 < StarDisc 480 < Bg 490 < 491 細節 < 500 字）`,
      );
      // 保留原 order 者維持原值（本輪僅合併靜態層 491/492/493）
      check(
        orderAt(['Dim']) === 450 &&
          orderAt(['StarDisc']) === 480 &&
          orderAt(['Card', 'Bg']) === 490 &&
          orderAt(['RetriggerBanner', 'Bg']) === 490 &&
          orderAt(['Sweep']) === 515 &&
          orderAt(['Card', 'Eyebrow']) === 500 &&
          orderAt(['Card', 'PayoutPill', 'Label']) === 500 &&
          orderAt(['Card', 'HintPill', 'Label']) === 500,
        `${fgTag}: 未合併節點需維持原 order（Dim 450／StarDisc 480／Bg 490／Sweep 515／文字 500）`,
      );
    }
  }

  // ── 主畫面靜態層 100/110/120 合批斷言（=== 100、同 order 遍歷順序、跨父遮擋不翻轉）──
  {
    const canvasIdMain = findChildByName(sceneDoc, 1, 'Canvas');
    const mainTag = '主畫面靜態層合批';
    if (canvasIdMain !== null) {
      const expected100 = [
        'TopBar/Bg',
        'TopBar/BalanceCard',
        'TopBar/BetCard',
        'TopBar/WinCard',
        'ReelFrame',
        'Sidebar/FreeGamePanel/Bg',
        'Sidebar/BetInfoCard',
        'ControlBar/Bg',
        'ControlBar/BetMinus',
        'ControlBar/BetPill',
        'ControlBar/BetPlus',
        'ControlBar/StartButton',
        'ControlBar/AutoButton',
        'ControlBar/SpeedButton',
        'ControlBar/SoundButton',
        'ControlBar/HelpButton',
      ];
      // 合併前原始 order（用於重疊節點遮擋不翻轉檢查）
      const originalOrder = {
        'TopBar/Bg': 100,
        'TopBar/BalanceCard': 110,
        'TopBar/BetCard': 110,
        'TopBar/WinCard': 110,
        ReelFrame: 100,
        'Sidebar/FreeGamePanel/Bg': 110,
        'Sidebar/BetInfoCard': 110,
        'ControlBar/Bg': 100,
        'ControlBar/BetMinus': 120,
        'ControlBar/BetPill': 110,
        'ControlBar/BetPlus': 120,
        'ControlBar/StartButton': 120,
        'ControlBar/AutoButton': 120,
        'ControlBar/SpeedButton': 120,
        'ControlBar/SoundButton': 120,
        'ControlBar/HelpButton': 120,
      };
      const orderOfMain = (id) => {
        const sid = componentOfType(sceneDoc, id, 'cc.Sorting2D');
        return sid !== null ? sceneDoc[sid]._sortingOrder : null;
      };
      const mainRenderers = [];
      const walkMain = (id, base, inMask) => {
        const n = sceneDoc[id];
        const p = id === canvasIdMain ? '' : base ? `${base}/${n._name}` : n._name;
        const spId = componentOfType(sceneDoc, id, 'cc.Sprite');
        const lbId = componentOfType(sceneDoc, id, 'cc.Label');
        if (spId !== null || lbId !== null) {
          mainRenderers.push({ path: p, id, order: orderOfMain(id), isSprite: spId !== null, inMask });
        }
        const maskNext = inMask || componentOfType(sceneDoc, id, 'cc.Mask') !== null;
        for (const childId of nodeChildren(sceneDoc, id)) {
          walkMain(childId, p, maskNext);
        }
      };
      walkMain(canvasIdMain, '', false);
      mainRenderers.forEach((r, i) => {
        r.dfs = i;
      });
      const paths100 = mainRenderers.filter((r) => r.order === 100).map((r) => r.path);
      check(
        paths100.length === expected100.length && paths100.every((p, i) => p === expected100[i]),
        `${mainTag}: order 100 群組需為 ${expected100.join(' → ')}（實際 ${paths100.join(' → ')}）`,
      );
      // 全 scene／prefab（含隱藏節點）不得有 101..129 的夾層 order
      const trapped = [];
      for (const [file, doc] of Object.entries(docs)) {
        if (!doc) {
          continue;
        }
        for (let i = 0; i < doc.length; i += 1) {
          const comp = doc[i];
          if (comp && comp.__type__ === 'cc.Sorting2D' && comp._sortingOrder > 100 && comp._sortingOrder < 130) {
            trapped.push(`${rel(file)}@${i}:${comp._sortingOrder}`);
          }
        }
      }
      check(trapped.length === 0, `${mainTag}: 101..129 不得有夾層 order（${trapped.join(', ')}）`);
      // 同 sortingLayer／同 UI atlas／同材質與 BlendMode；且不在任何 Mask 之下
      const uiTexDirMain = join(ASSETS, 'textures', 'slot53', 'ui');
      const mainAtlasDirs = new Set();
      const entries100 = mainRenderers.filter((r) => expected100.includes(r.path));
      for (const r of entries100) {
        const sid = componentOfType(sceneDoc, r.id, 'cc.Sorting2D');
        check(sid !== null && sceneDoc[sid]._sortingLayer === 0, `${mainTag}: ${r.path} sortingLayer 應為 0`);
        check(!r.inMask, `${mainTag}: ${r.path} 不得位於 Mask 之下`);
        const spId = componentOfType(sceneDoc, r.id, 'cc.Sprite');
        const sp = spId !== null ? sceneDoc[spId] : null;
        if (check(!!sp, `${mainTag}: ${r.path} 需為 Sprite`)) {
          check(
            sp._customMaterial === null && sp._srcBlendFactor === 2 && sp._dstBlendFactor === 4,
            `${mainTag}: ${r.path} 需同為預設材質與 BlendMode（src ${sp._srcBlendFactor} / dst ${sp._dstBlendFactor}）`,
          );
          const frameUuid = sp._spriteFrame ? sp._spriteFrame.__uuid__ : null;
          const resolved = frameUuid ? resolveUuid(frameUuid) : null;
          if (check(!!resolved, `${mainTag}: ${r.path} 缺少 SpriteFrame 參照`)) {
            const metaDir = dirname(resolved.entry.path);
            mainAtlasDirs.add(metaDir);
            check(
              metaDir === uiTexDirMain && existsSync(ATLAS_PAC_PATH),
              `${mainTag}: ${r.path} 需使用 UI atlas（slot53-all.pac）貼圖`,
            );
          }
        }
      }
      check(mainAtlasDirs.size === 1, `${mainTag}: 100 群組需全數落在同一個 atlas（實際 ${[...mainAtlasDirs].join(', ')}）`);
      // 排序後繪製順序中 100 群組連續（不被 Mask／異貼圖／異材質穿插）
      const sortedMain = [...mainRenderers].sort((a, b) => {
        if (a.order !== b.order) {
          return (a.order ?? 0) - (b.order ?? 0);
        }
        return a.dfs - b.dfs;
      });
      const first100 = sortedMain.findIndex((r) => r.order === 100);
      const run100 = sortedMain.slice(first100, first100 + expected100.length);
      check(
        first100 >= 0 && run100.every((r) => r.order === 100),
        `${mainTag}: 100 群組在排序後繪製順序中需連續（不可穿插 Mask／字型貼圖／不同材質）`,
      );
      // 跨父節點遮擋核對：合併後所有重疊節點的相對前後順序不得翻轉
      const absRect = (id) => {
        const r = nodeVisualRect(sceneDoc, id);
        let p = sceneDoc[id]._parent ? sceneDoc[id]._parent.__id__ : null;
        let ox = 0;
        let oy = 0;
        while (p !== null && p !== canvasIdMain) {
          const pn = sceneDoc[p];
          ox += pn._lpos.x;
          oy += pn._lpos.y;
          p = pn._parent ? pn._parent.__id__ : null;
        }
        return { left: r.left + ox, right: r.right + ox, bottom: r.bottom + oy, top: r.top + oy };
      };
      const rects100 = new Map(entries100.map((r) => [r.path, absRect(r.id)]));
      let overlapPairs = 0;
      const flips = [];
      for (let i = 0; i < entries100.length; i += 1) {
        for (let j = i + 1; j < entries100.length; j += 1) {
          const a = entries100[i];
          const b = entries100[j];
          const ra = rects100.get(a.path);
          const rb = rects100.get(b.path);
          const overlap =
            ra.left < rb.right && ra.right > rb.left && ra.bottom < rb.top && ra.top > rb.bottom;
          if (!overlap) {
            continue;
          }
          overlapPairs += 1;
          const oa = originalOrder[a.path];
          const ob = originalOrder[b.path];
          const oldBefore = oa !== ob ? oa < ob : a.dfs < b.dfs;
          const newBefore = a.dfs < b.dfs;
          if (oldBefore !== newBefore) {
            flips.push(`${a.path} vs ${b.path}`);
          }
        }
      }
      check(
        overlapPairs > 0 && flips.length === 0,
        `${mainTag}: 重疊節點合併後前後順序不可翻轉（重疊 ${overlapPairs} 對，翻轉 ${flips.join(', ') || '無'}）`,
      );
      // 跨群組關鍵遮擋維持嚴格 >；未合併節點維持原 order
      const orderAtMain = (path) => {
        const id = getPath(sceneDoc, canvasIdMain, path);
        return id !== null ? orderOfMain(id) : null;
      };
      check(
        orderAtMain(['Background']) === 0 &&
          orderAtMain(['TopBar', 'Bg']) === 100 &&
          orderAtMain(['Sidebar', 'FreeGamePanel', 'ProgressBar']) === 130 &&
          orderAtMain(['Sidebar', 'FreeGamePanel', 'ProgressBar', 'ProgressFill']) === 131 &&
          orderAtMain(['TopBar', 'Title']) === 300 &&
          orderAtMain(['Toast']) === 355 &&
          orderAtMain(['HelpOverlay', 'Mask']) === 400 &&
          orderAtMain(['HelpOverlay', 'Panel']) === 410 &&
          orderAtMain(['HelpOverlay', 'Panel', 'CloseButton']) === 415 &&
          orderAtMain(['HelpOverlay', 'Panel', 'Title']) === 420 &&
          orderAtMain(['HelpOverlay', 'Panel', 'CloseButton', 'Label']) === 425 &&
          orderAtMain(['BannerOverlay', 'Mask']) === 430 &&
          orderAtMain(['BannerOverlay', 'Title']) === 440 &&
          orderAtMain(['BannerOverlay', 'Amount']) === 441 &&
          orderAtMain(['BannerOverlay', 'Hint']) === 442 &&
          orderAtMain(['FreeGameIntro', 'Dim']) === 450,
        `${mainTag}: 未合併節點需維持原 order（背景 0／進度 130-131／文字 300／Toast 355／Help 400-425／Banner 430-442／報獎 450+）`,
      );
      check(
        orderAtMain(['Background']) < orderAtMain(['TopBar', 'Bg']) &&
          orderAtMain(['TopBar', 'Bg']) < orderAtMain(['Sidebar', 'FreeGamePanel', 'ProgressBar']) &&
          orderAtMain(['Sidebar', 'FreeGamePanel', 'ProgressBar']) < orderAtMain(['TopBar', 'Title']) &&
          orderAtMain(['TopBar', 'Title']) < orderAtMain(['Toast']) &&
          orderAtMain(['Toast']) < orderAtMain(['HelpOverlay', 'Mask']) &&
          orderAtMain(['HelpOverlay', 'Mask']) < orderAtMain(['BannerOverlay', 'Mask']) &&
          orderAtMain(['BannerOverlay', 'Mask']) < orderAtMain(['FreeGameIntro', 'Dim']),
        `${mainTag}: 跨群組關鍵遮擋需維持嚴格 >（0 < 100 < 130 < 300 < 355 < 400 < 430 < 450）`,
      );
    }
  }
}
check(sortingRenderersTotal === sortingComponentsTotal && sortingRenderersTotal > 0,
  `Sorting2D 總覆蓋率應 100%（${sortingComponentsTotal}/${sortingRenderersTotal}）`);

// Sorting2D 模組啟用狀態必須與 Sorting2D 元件存在一致
// 模組 key 來源：引擎 editor/engine-features/render-config.json 的 "sorting-2d"（cc.config.json 同 key，overrideConstants.USE_SORTING_2D）
const SORTING_2D_MODULE_KEY = 'sorting-2d';
const ENGINE_SETTINGS_PATH = join(ROOT, 'settings', 'v2', 'packages', 'engine.json');
let sorting2DComponentsInDocs = 0;
for (const file of filesToCheck) {
  const doc = docs[file];
  if (!doc) {
    continue;
  }
  for (const obj of doc) {
    if (obj && obj.__type__ === 'cc.Sorting2D') {
      sorting2DComponentsInDocs += 1;
    }
  }
}
check(sorting2DComponentsInDocs === sortingComponentsTotal,
  `Sorting2D 元件掃描數不一致（文件 ${sorting2DComponentsInDocs} vs scope ${sortingComponentsTotal}）`);
let engineModuleSource = '(missing)';
if (check(existsSync(ENGINE_SETTINGS_PATH), `缺少引擎模組設定檔: ${rel(ENGINE_SETTINGS_PATH)}`)) {
  const engineSettings = readJson(ENGINE_SETTINGS_PATH);
  // Cocos Creator 3.8.8 編輯器改寫設定後會產出 modules.configs.defaultConfig（includeModules + cache），
  // 舊格式為 modules.includeModules；有效設定優先取 defaultConfig，其次退回舊欄位。
  const defaultConfig = engineSettings.modules && engineSettings.modules.configs
    ? engineSettings.modules.configs.defaultConfig
    : null;
  const effective = defaultConfig && Array.isArray(defaultConfig.includeModules)
    ? { list: defaultConfig.includeModules, cache: defaultConfig.cache || {}, source: 'modules.configs.defaultConfig' }
    : engineSettings.modules && Array.isArray(engineSettings.modules.includeModules)
      ? { list: engineSettings.modules.includeModules, cache: null, source: 'modules.includeModules' }
      : null;
  check(effective !== null, `${rel(ENGINE_SETTINGS_PATH)} 缺少有效的引擎模組 includeModules 設定`);
  if (effective) {
    engineModuleSource = effective.source;
    const moduleEnabled = effective.list.includes(SORTING_2D_MODULE_KEY);
    const cacheEntry = effective.cache && effective.cache[SORTING_2D_MODULE_KEY];
    const cacheDisabled = !!(cacheEntry && cacheEntry._value === false);
    if (sorting2DComponentsInDocs > 0) {
      check(moduleEnabled,
        `prefab/scene 內有 ${sorting2DComponentsInDocs} 個 cc.Sorting2D 元件，但 ${rel(ENGINE_SETTINGS_PATH)}（${effective.source}）未啟用 "${SORTING_2D_MODULE_KEY}"（Feature Cropping → 2D Rendering Sorting）`);
      check(!cacheDisabled,
        `${rel(ENGINE_SETTINGS_PATH)}（${effective.source}）的 cache["${SORTING_2D_MODULE_KEY}"]._value 為 false，等於未啟用`);
      check(effective.list.includes('2d'), `"${SORTING_2D_MODULE_KEY}" 依賴模組 "2d"，includeModules 必須包含 "2d"`);
    } else {
      check(!moduleEnabled || cacheDisabled,
        `未使用 cc.Sorting2D 但 ${rel(ENGINE_SETTINGS_PATH)}（${effective.source}）啟用了 "${SORTING_2D_MODULE_KEY}"（狀態不一致）`);
    }
  }
}

// 圖集（Auto Atlas .pac）設定與 SpriteFrame 覆蓋：單一 .pac 位於 textures/slot53/，遞迴收納 symbols/ 與 ui/
const rootPacs = readdirSync(TEX_ROOT).filter((f) => f.endsWith('.pac'));
check(rootPacs.length === 1 && rootPacs[0] === 'slot53-all.pac', `textures/slot53 應有唯一 .pac（slot53-all.pac；實際 ${rootPacs.join(', ') || '(無)'}）`);
for (const sub of ['symbols', 'ui']) {
  const strayPacs = readdirSync(join(TEX_ROOT, sub)).filter((f) => f.endsWith('.pac'));
  check(strayPacs.length === 0, `textures/slot53/${sub} 不可再有 .pac（實際 ${strayPacs.join(', ')}；單一圖集在 slot53-all.pac）`);
}
if (existsSync(ATLAS_PAC_PATH)) {
  const data = readJson(ATLAS_PAC_PATH);
  check(data.__type__ === 'cc.SpriteAtlas', `${rel(ATLAS_PAC_PATH)} 應為 cc.SpriteAtlas`);
  const metaPath = `${ATLAS_PAC_PATH}.meta`;
  check(existsSync(metaPath), `缺少 ${rel(metaPath)}`);
  if (existsSync(metaPath)) {
    const meta = readJson(metaPath);
    check(meta.importer === 'auto-atlas', `${rel(metaPath)} importer 應為 auto-atlas`);
    const ud = meta.userData;
    check(ud.maxWidth === 2048 && ud.maxHeight === 2048, `${rel(metaPath)} 圖集最大尺寸應為 2048×2048`);
    check(ud.padding === 2, `${rel(metaPath)} padding 應為 2`);
    check(ud.algorithm === 'MaxRects', `${rel(metaPath)} algorithm 應為 MaxRects`);
    check(ud.allowRotation === false, `${rel(metaPath)} allowRotation 應為 false`);
    check(ud.filterUnused === true, `${rel(metaPath)} filterUnused 應為 true`);
    check(
      ud.removeTextureInBundle === true && ud.removeImageInBundle === true && ud.removeSpriteAtlasInBundle === true,
      `${rel(metaPath)} removeTextureInBundle／removeImageInBundle／removeSpriteAtlasInBundle 應為 true（移除已被圖集取代的原圖）`,
    );
  }
}

// 所有被 prefab/scene 參照的 SpriteFrame：背景獨立（packable=false），其餘必須位於有 .pac 的資料夾
const referencedFrames = new Set();
for (const file of filesToCheck) {
  const doc = docs[file];
  if (!doc) {
    continue;
  }
  walkRefs(doc, rel(file), () => {}, (uuid) => {
    const resolved = resolveUuid(uuid);
    if (!resolved || !resolved.sub || resolved.sub.importer !== 'sprite-frame') {
      return;
    }
    referencedFrames.add(resolved.entry.path);
  });
}
const packedFrames = new Set();
const standaloneFrames = [];
for (const metaPath of referencedFrames) {
  const meta = readJson(metaPath);
  const sfKey = Object.keys(meta.subMetas).find((key) => meta.subMetas[key].importer === 'sprite-frame');
  const userData = meta.subMetas[sfKey].userData;
  const baseName = metaPath.replace(/\\/g, '/').split('/').pop().replace(/\.png\.meta$/, '');
  const dir = dirname(metaPath);
  const standaloneNames = new Set(['bg_stars', 'fg_vignette']);
  if (standaloneNames.has(baseName)) {
    check(userData.packable === false, `${baseName}.png 應設 packable=false（超過圖集上限獨立不進圖集）`);
    standaloneFrames.push(baseName);
  } else {
    check(existsSync(ATLAS_PAC_PATH), `${rel(metaPath)} 缺少自動圖集（${rel(ATLAS_PAC_PATH)}）`);
    check(userData.packable !== false, `${rel(metaPath)} 應 packable=true 以進圖集`);
    packedFrames.add(baseName);
  }
}
const STANDALONE_IMAGE_NAMES = new Set(['bg_stars', 'fg_vignette']);
for (const name of Object.keys(imageMetaByName)) {
  const meta = imageMetaByName[name].meta;
  const sfKey = Object.keys(meta.subMetas).find((key) => meta.subMetas[key].importer === 'sprite-frame');
  const userData = meta.subMetas[sfKey].userData;
  if (STANDALONE_IMAGE_NAMES.has(name)) {
    check(userData.packable === false, `${name}.png.meta 應 packable=false`);
  } else {
    check(userData.packable === true, `${name}.png.meta 應 packable=true`);
  }
}

// ── 9. 結果輸出 ───────────────────────────────────────────
if (errors.length > 0) {
  console.error(`FAILED: ${errors.length} 個問題（已執行 ${checksRun} 項檢查）`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exitCode = 1;
} else {
  console.log('PASS verify-refs');
  console.log(`- files checked: ${filesToCheck.map((f) => rel(f)).join(', ')}`);
  console.log(`- metas indexed: ${topUuids.size} top-level UUIDs (unique), ${compressedScriptTypes.size} script types`);
  console.log(`- __id__ refs: ${idRefCount}, __uuid__ refs: ${uuidRefCount}`);
  console.log(`- custom @property values checked: ${customPropCount}`);
  console.log(`- PNG metas: ${Object.keys(imageMetaByName).length} images, 9-slice borders verified for ${Object.keys(EXPECTED_BORDERS).length}`);
  console.log(`- labels checked (scale 0.5 / fontSize×2 / CHAR / font / bold): ${labelsChecked}, max fontSize=${observedMaxFontSize}/${MAX_LABEL_FONT_SIZE}, max lineHeight=${observedMaxLineHeight}/${MAX_LABEL_LINE_HEIGHT}, style combos=${observedLabelCombos.size}`);
  console.log(`- Sorting2D coverage: ${sortingComponentsTotal}/${sortingRenderersTotal} renderers`);
  console.log(`- engine module "sorting-2d": enabled in settings/v2/packages/engine.json (${engineModuleSource}), components=${sorting2DComponentsInDocs}`);
  console.log(`- atlas: packed frames ${packedFrames.size}, standalone ${standaloneFrames.join(', ') || '(none)'}`);
  console.log(`- fonts: NotoSansTC-Regular.ttf + NotoSansTC-Bold.ttf (subset, ttf-font)`);
  console.log(`- hierarchy, key transforms, label texts, hidden nodes, empty containers: OK`);
  console.log(`- checks executed: ${checksRun}`);
}
