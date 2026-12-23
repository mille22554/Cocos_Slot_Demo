// debug 強制情境：由假後端改寫盤面，確保演出與判定一致
import type { DebugScenario, Cell } from './types';
import { Slot53Error } from './errors';

interface ForcedCell {
  col: number;
  row: number;
  cell: Cell;
}

// 觸發免費／再觸發：固定 3 個 SCATTER，涵蓋不同欄位
const SCATTER_POSITIONS: readonly [number, number][] = [
  [0, 0],
  [2, 1],
  [4, 2],
];

// WILD 收集：1 個 WILD + 4 個 MONEY（不同金額倍數）
const WILD_COLLECT_FORCED: readonly ForcedCell[] = [
  { col: 2, row: 1, cell: { symbol: 'WILD' } },
  { col: 0, row: 0, cell: { symbol: 'MONEY', moneyMultiplier: 5 } },
  { col: 1, row: 0, cell: { symbol: 'MONEY', moneyMultiplier: 3 } },
  { col: 3, row: 0, cell: { symbol: 'MONEY', moneyMultiplier: 2 } },
  { col: 4, row: 0, cell: { symbol: 'MONEY', moneyMultiplier: 1 } },
];

// 大獎：中排（連線 0：1-1-1-1-1）前 4 欄星球 + 第 5 欄銅礦 → 星球 4 連 = 20 倍總下注（≥ BIG WIN 15 倍）
const BIG_WIN_FORCED: readonly ForcedCell[] = [
  { col: 0, row: 1, cell: { symbol: 'PLANET' } },
  { col: 1, row: 1, cell: { symbol: 'PLANET' } },
  { col: 2, row: 1, cell: { symbol: 'PLANET' } },
  { col: 3, row: 1, cell: { symbol: 'PLANET' } },
  { col: 4, row: 1, cell: { symbol: 'COPPER' } },
];

export function applyDebugScenario(
  grid: Cell[][],
  scenario: DebugScenario,
  isFreeGame: boolean,
): void {
  if (scenario === 'retrigger' && !isFreeGame) {
    throw new Slot53Error('INVALID_DEBUG_SCENARIO', '「再觸發」情境僅限免費遊戲中使用');
  }

  // 先清掉盤面上其他 SCATTER，讓情境可預期
  scrubScatters(grid);

  switch (scenario) {
    case 'trigger-free':
    case 'retrigger': {
      for (const [col, row] of SCATTER_POSITIONS) {
        grid[col][row] = { symbol: 'SCATTER' };
      }
      break;
    }
    case 'wild-collect': {
      // 清掉盤面上其他 MONEY，確保情境固定為 4 個星幣（總額 11 倍總下注）
      scrubMoney(grid);
      applyForced(grid, WILD_COLLECT_FORCED);
      break;
    }
    case 'big-win': {
      applyForced(grid, BIG_WIN_FORCED);
      break;
    }
  }
}

function scrubScatters(grid: Cell[][]): void {
  for (const column of grid) {
    for (let row = 0; row < column.length; row += 1) {
      if (column[row].symbol === 'SCATTER') {
        column[row] = { symbol: 'COPPER' };
      }
    }
  }
}

function scrubMoney(grid: Cell[][]): void {
  for (const column of grid) {
    for (let row = 0; row < column.length; row += 1) {
      if (column[row].symbol === 'MONEY') {
        column[row] = { symbol: 'COPPER' };
      }
    }
  }
}

function applyForced(grid: Cell[][], forced: readonly ForcedCell[]): void {
  for (const item of forced) {
    grid[item.col][item.row] = { ...item.cell };
  }
}
