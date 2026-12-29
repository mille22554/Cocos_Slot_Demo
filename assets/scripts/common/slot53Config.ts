// 5×3 老虎機設定檔（前端、假後端與測試共用同一份，不另外寫死）
// 主題：《星礦工坊》Star Ore Workshop（太空採礦）

export const GAME_TITLE = '星礦工坊';
export const GAME_TITLE_EN = 'Star Ore Workshop';

// ── 盤面 ────────────────────────────────────────────────
export const BOARD_COLUMNS = 5;
export const BOARD_ROWS = 3;
export const LINE_COUNT = 10;
export const LINE_BET_DIVISOR = 10;

// ── 符號 ────────────────────────────────────────────────
export type RegularSymbolId =
  | 'PLANET'
  | 'SHIP'
  | 'ROVER'
  | 'DRILL'
  | 'CRYSTAL'
  | 'GOLD'
  | 'SILVER'
  | 'COPPER';

export type SymbolId = RegularSymbolId | 'WILD' | 'SCATTER' | 'MONEY';

// 順序同時作為同額時的取捨順序（PLANET 優先）
export const REGULAR_SYMBOLS: readonly RegularSymbolId[] = [
  'PLANET',
  'SHIP',
  'ROVER',
  'DRILL',
  'CRYSTAL',
  'GOLD',
  'SILVER',
  'COPPER',
];

export const SYMBOL_IDS: readonly SymbolId[] = [
  ...REGULAR_SYMBOLS,
  'WILD',
  'SCATTER',
  'MONEY',
];

export const SYMBOL_LABELS: Record<SymbolId, string> = {
  PLANET: '星球',
  SHIP: '採礦船',
  ROVER: '探測車',
  DRILL: '鑽頭',
  CRYSTAL: '水晶',
  GOLD: '金礦',
  SILVER: '銀礦',
  COPPER: '銅礦',
  WILD: '核心能源',
  SCATTER: '傳送門',
  MONEY: '星幣',
};

// 盤面每格獨立抽符號用的權重
export const SYMBOL_WEIGHTS: Record<SymbolId, number> = {
  PLANET: 3,
  SHIP: 4,
  ROVER: 5,
  DRILL: 6,
  CRYSTAL: 8,
  GOLD: 10,
  SILVER: 12,
  COPPER: 14,
  WILD: 3,
  SCATTER: 3,
  MONEY: 3,
};

// 連線賠付：線注倍數（線注 = 總下注 / 10），[3 連, 4 連, 5 連]
export const LINE_PAYOUTS: Record<RegularSymbolId, readonly [number, number, number]> = {
  PLANET: [50, 200, 1000],
  SHIP: [25, 100, 400],
  ROVER: [15, 60, 250],
  DRILL: [10, 40, 150],
  CRYSTAL: [8, 25, 100],
  GOLD: [5, 20, 80],
  SILVER: [4, 15, 60],
  COPPER: [3, 10, 40],
};

// ── 連線定義（每欄的列位置，0 上／1 中／2 下）────────────
export const LINES: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [1, 0, 1, 0, 1],
];

// ── Scatter 與免費遊戲 ──────────────────────────────────
// 任意位置 3／4／5 個 SCATTER 的派彩（總下注倍數）與免費次數
export const SCATTER_AWARDS: readonly {
  count: number;
  payMultiplier: number;
  freeSpins: number;
}[] = [
  { count: 3, payMultiplier: 2, freeSpins: 8 },
  { count: 4, payMultiplier: 10, freeSpins: 12 },
  { count: 5, payMultiplier: 50, freeSpins: 15 },
];

// ── 金錢符號與倍率進度 ──────────────────────────────────
// MONEY 金額 = 總下注 × 倍數；倍數依權重抽（權重總和 100）
export const MONEY_MULTIPLIERS: readonly { multiplier: number; weight: number }[] = [
  { multiplier: 0.2, weight: 35 },
  { multiplier: 0.5, weight: 30 },
  { multiplier: 1, weight: 25 },
  { multiplier: 2, weight: 8 },
  { multiplier: 4, weight: 2 },
];

export const MULTIPLIER_UPGRADE_PROGRESS = 6;
export const MIN_FREE_MULTIPLIER = 1;
export const MAX_FREE_MULTIPLIER = 10;

// ── 下注與錢包 ──────────────────────────────────────────
export const BET_LEVELS: readonly number[] = [10, 20, 50, 100, 200, 500];
export const DEFAULT_BET = 50;
export const INITIAL_BALANCE = 100000;
export const TOPUP_AMOUNT = 10000;

// ── 假後端模擬延遲（毫秒）──────────────────────────────
export const SIM_DELAY_MIN_MS = 150;
export const SIM_DELAY_MAX_MS = 400;

// ── 大獎分級（演出用，本局派彩 / 總下注）────────────────
export const BIG_WIN_THRESHOLD = 15;
export const MEGA_WIN_THRESHOLD = 40;

// ── 除錯入口管制（純函式；isPreview 由呼叫端傳入，不讀環境） ──
const LOCAL_DEBUG_HOSTNAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** 主機名稱是否為嚴格本機（大小寫無關；空字串與 localhost.example.com 類皆不算） */
export function isLocalDebugHost(hostname: unknown): boolean {
  return typeof hostname === 'string' && LOCAL_DEBUG_HOSTNAMES.has(hostname.toLowerCase());
}

/** 是否允許除錯功能（強制情境／Debug 浮層）：本機或編輯器預覽 */
export function isDebugFeatureAllowed(hostname: unknown, isPreview: boolean): boolean {
  return isPreview === true || isLocalDebugHost(hostname);
}

/** Debug 浮層是否顯示：非本機／非預覽一律 false；本機 ?debug=0/false 隱藏，其餘顯示 */
export function shouldShowDebugPanel(
  hostname: unknown,
  isPreview: boolean,
  debugParam: string | null | undefined,
): boolean {
  if (!isDebugFeatureAllowed(hostname, isPreview)) {
    return false;
  }
  return debugParam !== '0' && debugParam !== 'false';
}
