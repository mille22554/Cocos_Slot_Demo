// 測試輔助：盤面建構與派彩一致性檢查
import assert from 'node:assert/strict';
import {
  BOARD_COLUMNS,
  BOARD_ROWS,
  LINES,
} from '../assets/scripts/common/slot53Config';
import type { SymbolId } from '../assets/scripts/common/slot53Config';
import type { Cell, SpinResult } from '../assets/scripts/server/types';
import { roundMoney } from '../assets/scripts/server/wallet';

export function blankGrid(fill: SymbolId = 'COPPER'): Cell[][] {
  const grid: Cell[][] = [];
  for (let col = 0; col < BOARD_COLUMNS; col += 1) {
    const column: Cell[] = [];
    for (let row = 0; row < BOARD_ROWS; row += 1) {
      column.push({ symbol: fill });
    }
    grid.push(column);
  }
  return grid;
}

/** 把指定連線上的 5 格換成給定符號（由第 0 欄到第 4 欄） */
export function setLine(grid: Cell[][], lineIndex: number, symbols: SymbolId[]): void {
  const rows = LINES[lineIndex];
  symbols.forEach((symbol, col) => {
    grid[col][rows[col]] = { symbol };
  });
}

export function put(
  grid: Cell[][],
  col: number,
  row: number,
  cell: Cell,
): void {
  grid[col][row] = cell;
}

export function sumLineWins(result: SpinResult): number {
  let sum = 0;
  for (const win of result.lineWins) {
    sum += win.amount;
  }
  return sum;
}

/** 驗證 SpinResult 金額自洽（v1.1）：totalWin = lineWins 合計 + scatterWin + collectedMoney */
export function assertWinConsistent(result: SpinResult): void {
  const expected = roundMoney(
    sumLineWins(result) + result.scatterWin + result.collectedMoney,
  );
  assert.equal(result.totalWin, expected, 'totalWin 應等於 lineWins 合計 + scatterWin + collectedMoney');
}
