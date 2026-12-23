// 下載 Noto Sans TC（OFL）可變字型，實例化 Regular(400) / Bold(700) 並子集化為 TTF
// 產出：assets/fonts/NotoSansTC-Regular.ttf、assets/fonts/NotoSansTC-Bold.ttf 與 .meta
//       docs/licenses/OFL-NotoSansTC.txt、tools/font-charset.txt
// 執行：node tools/build-fonts.mjs（需系統有 python + fonttools / pyftsubset）
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const FONT_DIR = join(ASSETS, 'fonts');
const DOCS_LICENSE_DIR = join(ROOT, 'docs', 'licenses');
const TOOLS_DIR = join(ROOT, 'tools');
const CACHE_DIR = join(process.env.TEMP || process.env.TMP || '/tmp', 'opencode', 'noto-sans-tc-src');

const VAR_FONT_URL = 'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf';
const OFL_URL = 'https://raw.githubusercontent.com/google/fonts/main/ofl/notosanstc/OFL.txt';
const VAR_FONT_FILE = join(CACHE_DIR, 'NotoSansTC[wght].ttf');
const OFL_FILE = join(DOCS_LICENSE_DIR, 'OFL-NotoSansTC.txt');
const CHARSET_FILE = join(TOOLS_DIR, 'font-charset.txt');

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function makeUuid(seed) {
  const digest = createHash('sha256').update(seed).digest('hex').slice(0, 32).split('');
  digest[12] = '4';
  digest[16] = ((parseInt(digest[16], 16) & 0x3) | 0x8).toString(16);
  const s = digest.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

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

async function ensureDownload(url, file, minBytes = 1000) {
  if (existsSync(file) && statSync(file).size >= minBytes) {
    return;
  }
  console.log(`downloading ${url} ...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`下載失敗 ${res.status} ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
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

function collectCharset() {
  const chars = new Set();
  // ASCII 可列印字元
  for (let code = 0x20; code <= 0x7e; code += 1) {
    chars.add(String.fromCodePoint(code));
  }
  // 常見中文標點與符號
  for (const ch of '，。、：；！？「」『』（）【】《》〈〉／×÷→←↑↓•·－＋％～‧…—−≥≤') {
    chars.add(ch);
  }
  const sources = [];
  walk(join(ASSETS, 'scripts'), sources);
  sources.push(join(ROOT, 'docs', 'SPEC-slot53.md'));
  sources.push(join(ROOT, 'docs', 'EDITOR-ASSEMBLY.md'));
  const prefabDir = join(ASSETS, 'prefabs');
  if (existsSync(prefabDir)) {
    for (const file of walk(prefabDir)) {
      if (file.endsWith('.prefab')) {
        sources.push(file);
      }
    }
  }
  const sceneFile = join(ASSETS, 'scenes', 'Slot53.scene');
  if (existsSync(sceneFile)) {
    sources.push(sceneFile);
  }
  for (const file of sources) {
    if (!existsSync(file) || !file.endsWith('.ts') && !file.endsWith('.md') && !file.endsWith('.prefab') && !file.endsWith('.scene')) {
      continue;
    }
    const text = readFileSync(file, 'utf8');
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (code >= 0x20 && code !== 0x7f) {
        chars.add(ch);
      }
    }
  }
  return [...chars].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');
}

function runOrThrow(command, args) {
  const result = spawnSync(command, args, { stdio: 'pipe', encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 失敗\n${result.stdout}\n${result.stderr}`);
  }
}

function formatKB(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`;
}

async function main() {
  mkdirSync(FONT_DIR, { recursive: true });
  mkdirSync(DOCS_LICENSE_DIR, { recursive: true });
  mkdirSync(CACHE_DIR, { recursive: true });

  await ensureDownload(VAR_FONT_URL, VAR_FONT_FILE, 5_000_000);
  await ensureDownload(OFL_URL, OFL_FILE, 1000);

  const charset = collectCharset();
  writeFileSync(CHARSET_FILE, `${charset}\n`, 'utf8');
  console.log(`charset: ${[...charset].length} chars -> ${CHARSET_FILE.slice(ROOT.length + 1)}`);

  const targets = [
    { weight: 400, style: 'Regular' },
    { weight: 700, style: 'Bold' },
  ];
  for (const { weight, style } of targets) {
    const fullInstance = join(CACHE_DIR, `NotoSansTC-${style}-full.ttf`);
    if (!existsSync(fullInstance)) {
      runOrThrow('python', ['-m', 'fontTools.varLib.instancer', VAR_FONT_FILE, `wght=${weight}`, '-o', fullInstance, '--update-name-table']);
    }
    const outFile = join(FONT_DIR, `NotoSansTC-${style}.ttf`);
    runOrThrow('pyftsubset', [
      fullInstance,
      `--text-file=${CHARSET_FILE}`,
      `--output-file=${outFile}`,
      '--layout-features=*',
      '--no-hinting',
      '--notdef-glyph',
      '--notdef-outline',
      '--recommended-glyphs',
      '--name-IDs=*',
      '--name-legacy',
      '--name-languages=*',
    ]);
    const metaPath = `${outFile}.meta`;
    const uuid = ensureMeta(metaPath, () => ({
      ver: '1.0.1',
      importer: 'ttf-font',
      imported: true,
      uuid: makeUuid(`slot53:font:${style}`),
      files: ['.json', `NotoSansTC-${style}.ttf`],
      subMetas: {},
      userData: {},
    }));
    console.log(`NotoSansTC-${style}.ttf: ${formatKB(statSync(outFile).size)} uuid=${uuid}`);
  }
  const dirMeta = join(ASSETS, 'fonts.meta');
  ensureMeta(dirMeta, () => ({
    ver: '1.2.0',
    importer: 'directory',
    imported: true,
    uuid: makeUuid('slot53:dir:fonts'),
    files: [],
    subMetas: {},
    userData: {},
  }));
  console.log(`source variable font: ${formatKB(statSync(VAR_FONT_FILE).size)}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
