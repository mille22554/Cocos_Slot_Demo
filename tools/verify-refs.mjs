// 參照驗證腳本：檢查 prefab / scene 的所有 UUID、__id__、@property 指派、節點階層與隱藏狀態
// 執行：node tools/verify-refs.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const PREFAB_DIR = join(ASSETS, 'prefabs', 'slot53');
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
    Highlight: {},
    NameLabel: {},
    AmountLabel: {},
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
  const expectedScene = `${sceneDoc[1]._name}(Canvas(Camera, Background, TopBar(Bg, Title, TitleEn, BalanceCard(Name, Value), BetCard(Name, Value), WinCard(Name, Value)), ReelFrame, ReelView(ColumnsRoot), Sidebar(FreeGamePanel(Bg, Title, RemainingName, RemainingValue, MultiplierName, MultiplierValue, TotalWinName, TotalWinValue, ProgressLabel, ProgressBar(ProgressFill), Note), BetInfoCard(Title, BetName, BetValue, LineName, LineValue, LinesName, LinesValue, Note)), ControlBar(Bg, BetMinus(Label), BetPill(Caption, Value), BetPlus(Label), StartButton(Label), AutoButton(Label), SpeedButton(Label), SoundButton(Label), HelpButton(Label)), HelpOverlay(Mask, Panel(Title, LineContent, PaytableContent, RulesContent, CloseButton(Label)))))`;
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
    check(ui && ui._contentSize.width === expected.w && ui._contentSize.height === expected.h,
      `${label} 尺寸應為 ${expected.w}×${expected.h}（實際 ${ui ? `${ui._contentSize.width}×${ui._contentSize.height}` : '無 UITransform'}）`);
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
    expectNode(doc, 1, label, ['Highlight'], { w: 158, h: 158, x: 0, y: 0, active: false });
    expectNode(doc, 1, label, ['NameLabel'], { w: 140, h: 20, x: 0, y: -50 });
    expectNode(doc, 1, label, ['AmountLabel'], { w: 140, h: 34, x: 0, y: -18 });
  } else if (name === 'TopBar') {
    expectNode(doc, 1, label, [], { w: 1280, h: 76 });
  } else if (name === 'ControlBar') {
    expectNode(doc, 1, label, [], { w: 1280, h: 104 });
    expectNode(doc, 1, label, ['StartButton'], { w: 190, h: 66, x: -122, y: 0 });
  } else if (name === 'FreeGamePanel') {
    expectNode(doc, 1, label, [], { w: 260, h: 224, active: true });
    expectNode(doc, 1, label, ['ProgressBar'], { w: 196, h: 16, x: 0, y: -72 });
    expectNode(doc, 1, label, ['ProgressBar', 'ProgressFill'], { w: 196, h: 16, x: -98, y: 0, ax: 0, ay: 0.5, active: false });
  } else if (name === 'HelpOverlay') {
    expectNode(doc, 1, label, [], { w: 1280, h: 720, active: true });
    expectNode(doc, 1, label, ['Panel'], { w: 1120, h: 640, x: 0, y: 0 });
    expectNode(doc, 1, label, ['Panel', 'LineContent'], { w: 290, h: 360, x: -405, y: 85 });
    expectNode(doc, 1, label, ['Panel', 'PaytableContent'], { w: 300, h: 440, x: -80, y: 55 });
    expectNode(doc, 1, label, ['Panel', 'RulesContent'], { w: 440, h: 520, x: 322, y: 15 });
  }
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
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar'], { w: 260, h: 502, x: 486, y: 17 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar', 'FreeGamePanel'], { w: 260, h: 224, x: 0, y: 139, active: false });
    expectNode(sceneDoc, 1, label, ['Canvas', 'Sidebar', 'BetInfoCard'], { w: 260, h: 220, x: 0, y: -112 });
    expectNode(sceneDoc, 1, label, ['Canvas', 'ControlBar'], { w: 1280, h: 104, x: 0, y: -308, active: true });
    expectNode(sceneDoc, 1, label, ['Canvas', 'HelpOverlay'], { w: 1280, h: 720, x: 0, y: 0, active: false });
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
    },
    labelRefs: ['betInfoBetLabel', 'betInfoLineBetLabel'],
  },
  SymbolLibrary: {
    spriteFrameRefs: Object.keys(SYMBOL_IMAGES),
  },
  ReelView: {
    prefabRefs: { symbolPrefab: 'Symbol' },
    nodeRefs: { columnsRoot: 'ColumnsRoot' },
    componentRefs: { symbolLibrary: 'SymbolLibrary' },
  },
  SymbolView: {
    componentRefs: { icon: 'cc.Sprite', nameLabel: 'cc.Label', amountLabel: 'cc.Label' },
    nodeRefs: { highlight: 'Highlight' },
  },
  TopBar: {
    labelRefs: ['balanceLabel', 'betLabel', 'winLabel'],
  },
  ControlBar: {
    buttonRefs: ['betMinusButton', 'betPlusButton', 'startButton', 'autoButton', 'speedButton', 'soundButton', 'helpButton'],
    labelRefs: ['betValueLabel', 'speedLabel', 'soundLabel'],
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
  },
};

const BASE_COMPONENT_KEYS = new Set(['__type__', '_name', '_objFlags', 'node', '_enabled', '__prefab', '_id']);

function expectedPropNames(schema) {
  return [
    ...Object.keys(schema.componentRefs || {}),
    ...(schema.labelRefs || []),
    ...(schema.buttonRefs || []),
    ...Object.keys(schema.nodeRefs || {}),
    ...Object.keys(schema.prefabRefs || {}),
    ...(schema.spriteFrameRefs || []),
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
    if (schema.spriteFrameRefs && schema.spriteFrameRefs.includes(prop)) {
      const resolved = value.__uuid__ ? resolveUuid(value.__uuid__) : null;
      check(!!resolved && resolved.sub && resolved.sub.importer === 'sprite-frame', `${fileLabel}: ${scriptName}.${prop} 應參照 SpriteFrame`);
      if (resolved) {
        const metaName = resolved.entry.path.replace(/\\/g, '/').split('/').pop().replace(/\.png\.meta$/, '');
        check(metaName === SYMBOL_IMAGES[prop], `${fileLabel}: ${scriptName}.${prop} 應指向 ${SYMBOL_IMAGES[prop]}（實際 ${metaName}）`);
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
    [['BalanceCard', 'Value'], '10,000'],
    [['BetCard', 'Name'], '下注'],
    [['BetCard', 'Value'], '50'],
    [['WinCard', 'Name'], '贏分'],
    [['WinCard', 'Value'], '0'],
  ]);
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
    [['SpeedButton', 'Label'], '加速：關'],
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
  console.log(`- hierarchy, key transforms, label texts, hidden nodes, empty containers: OK`);
  console.log(`- checks executed: ${checksRun}`);
}
