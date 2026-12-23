// 盤面判定（純邏輯，不依賴 Cocos）：連線、Scatter、金錢收集
import {
  LINE_BET_DIVISOR,
  LINE_COUNT,
  LINE_PAYOUTS,
  LINES,
  REGULAR_SYMBOLS,
  SCATTER_AWARDS,
} from '../common/slot53Config';
import type { RegularSymbolId } from '../common/slot53Config';
import type { Cell, LineWin } from './types';
import { roundMoney } from './wallet';

export interface ScatterAward {
  count: number;
  payMultiplier: number;
  freeSpins: number;
}

export interface MoneyCollection {
  collectedMoney: number;
  collectedCount: number;
}

export interface ScatterEvaluation {
  scatterCount: number;
  scatterWin: number;
  freeSpinsAwarded: number;
}

export interface GridEvaluation {
  lineWins: LineWin[];
  scatterCount: number;
  scatterWin: number;
  freeSpinsAwarded: number;
  collectedMoney: number;
  collectedCount: number;
  totalWin: number;
}

export function lineBetOf(totalBet: number): number {
  return roundMoney(totalBet / LINE_BET_DIVISOR);
}

export function hasWild(grid: Cell[][]): boolean {
  for (const column of grid) {
    for (const cell of column) {
      if (cell.symbol === 'WILD') {
        return true;
      }
    }
  }
  return false;
}

export function countScatters(grid: Cell[][]): number {
  let count = 0;
  for (const column of grid) {
    for (const cell of column) {
      if (cell.symbol === 'SCATTER') {
        count += 1;
      }
    }
  }
  return count;
}

/** 3／4／5 個 SCATTER 的獎項；超過 5 個以 5 個計，未滿 3 個回傳 null */
export function getScatterAward(scatterCount: number): ScatterAward | null {
  if (scatterCount < 3) {
    return null;
  }
  const effective = Math.min(scatterCount, SCATTER_AWARDS[SCATTER_AWARDS.length - 1].count);
  const award = SCATTER_AWARDS.find((item) => item.count === effective);
  return award ? { count: award.count, payMultiplier: award.payMultiplier, freeSpins: award.freeSpins } : null;
}

/**
 * 判定單一連線：左起連續 3 個以上相同一般符號（WILD 可代替），
 * 同一線只取金額最高的一組；整線 5 個 WILD 會自然落成星球 5 連（最高賠付）。
 */
export function evaluateLine(
  grid: Cell[][],
  lineIndex: number,
  lineBet: number,
  multiplier = 1,
): LineWin | null {
  const rows = LINES[lineIndex];
  let best: LineWin | null = null;

  for (const symbol of REGULAR_SYMBOLS) {
    const cells: [number, number][] = [];
    for (let col = 0; col < rows.length; col += 1) {
      const row = rows[col];
      const cell = grid[col][row];
      if (cell.symbol === symbol || cell.symbol === 'WILD') {
        cells.push([col, row]);
      } else {
        break;
      }
    }
    if (cells.length < 3) {
      continue;
    }
    const amount = roundMoney(lineBet * payFor(symbol, cells.length) * multiplier);
    if (!best || amount > best.amount) {
      best = {
        lineIndex,
        symbol,
        count: cells.length,
        amount,
        cells,
      };
    }
  }

  return best;
}

function payFor(symbol: RegularSymbolId, count: number): number {
  return LINE_PAYOUTS[symbol][count - 3];
}

export function evaluateLineWins(grid: Cell[][], totalBet: number, multiplier = 1): LineWin[] {
  const lineBet = lineBetOf(totalBet);
  const wins: LineWin[] = [];
  for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
    const win = evaluateLine(grid, lineIndex, lineBet, multiplier);
    if (win) {
      wins.push(win);
    }
  }
  return wins;
}

/**
 * 金錢符號收集：基本局需盤面有至少 1 個 WILD 才收集全部 MONEY；
 * 免費局自動收集；多個 WILD 不重複收集（只掃描每個 MONEY 格一次）。
 * collectedMoney 為實際派彩（不乘免費局倍率）。
 */
export function evaluateMoneyCollection(
  grid: Cell[][],
  totalBet: number,
  isFreeGame: boolean,
): MoneyCollection {
  if (!isFreeGame && !hasWild(grid)) {
    return { collectedMoney: 0, collectedCount: 0 };
  }
  let collectedMoney = 0;
  let collectedCount = 0;
  for (const column of grid) {
    for (const cell of column) {
      if (cell.symbol === 'MONEY') {
        collectedMoney = roundMoney(collectedMoney + totalBet * (cell.moneyMultiplier ?? 1));
        collectedCount += 1;
      }
    }
  }
  return { collectedMoney, collectedCount };
}

export function evaluateScatters(grid: Cell[][], totalBet: number, multiplier = 1): ScatterEvaluation {
  const scatterCount = countScatters(grid);
  const award = getScatterAward(scatterCount);
  if (!award) {
    return { scatterCount, scatterWin: 0, freeSpinsAwarded: 0 };
  }
  return {
    scatterCount,
    scatterWin: roundMoney(totalBet * award.payMultiplier * multiplier),
    freeSpinsAwarded: award.freeSpins,
  };
}

/** 整合單局判定；本局倍率由呼叫端傳入（基本局固定 1，只套用於連線與 Scatter） */
export function evaluateGrid(
  grid: Cell[][],
  totalBet: number,
  multiplier: number,
  isFreeGame: boolean,
): GridEvaluation {
  const lineWins = evaluateLineWins(grid, totalBet, multiplier);
  const scatter = evaluateScatters(grid, totalBet, multiplier);
  const money = evaluateMoneyCollection(grid, totalBet, isFreeGame);

  let totalWin = 0;
  for (const win of lineWins) {
    totalWin += win.amount;
  }
  totalWin += scatter.scatterWin;
  // v1.1：免費局倍率只套用到連線與 Scatter；collectedMoney 不乘倍率，即實際派彩
  totalWin += money.collectedMoney;

  return {
    lineWins,
    scatterCount: scatter.scatterCount,
    scatterWin: scatter.scatterWin,
    freeSpinsAwarded: scatter.freeSpinsAwarded,
    collectedMoney: money.collectedMoney,
    collectedCount: money.collectedCount,
    totalWin: roundMoney(totalWin),
  };
}
