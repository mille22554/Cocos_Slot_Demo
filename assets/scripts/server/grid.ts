// 盤面生成：每格依權重表獨立抽符號；抽到 MONEY 再依權重抽金額倍數
import {
  BOARD_COLUMNS,
  BOARD_ROWS,
  MONEY_MULTIPLIERS,
  SYMBOL_IDS,
  SYMBOL_WEIGHTS,
} from '../common/slot53Config';
import type { Cell } from './types';
import type { Rng } from './rng';

export function generateGrid(rng: Rng): Cell[][] {
  const grid: Cell[][] = [];
  for (let col = 0; col < BOARD_COLUMNS; col += 1) {
    const column: Cell[] = [];
    for (let row = 0; row < BOARD_ROWS; row += 1) {
      const symbol = rng.pickWeighted(SYMBOL_IDS, (id) => SYMBOL_WEIGHTS[id]);
      const cell: Cell = { symbol };
      if (symbol === 'MONEY') {
        const entry = rng.pickWeighted(MONEY_MULTIPLIERS, (item) => item.weight);
        cell.moneyMultiplier = entry.multiplier;
      }
      column.push(cell);
    }
    grid.push(column);
  }
  return grid;
}
