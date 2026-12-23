// 轉輪區：5 欄 × 3 列 SymbolView，提供 setGrid 顯示假後端回傳的盤面
import { _decorator, Component } from 'cc';
import type { Cell } from '../server/types';
import { BOARD_COLUMNS, BOARD_ROWS, DEFAULT_BET } from '../common/slot53Config';
import { createUiNode } from '../common/uiKit';
import { SymbolView } from './SymbolView';

const { ccclass } = _decorator;

export const REEL_CELL_SIZE = 150;
export const REEL_CELL_GAP = 8;

export function reelGridWidth(): number {
  return BOARD_COLUMNS * REEL_CELL_SIZE + (BOARD_COLUMNS - 1) * REEL_CELL_GAP;
}

export function reelGridHeight(): number {
  return BOARD_ROWS * REEL_CELL_SIZE + (BOARD_ROWS - 1) * REEL_CELL_GAP;
}

@ccclass('ReelView')
export class ReelView extends Component {
  private symbols: SymbolView[][] = [];
  private built = false;

  build(): void {
    if (this.built) {
      return;
    }
    this.built = true;
    const pitch = REEL_CELL_SIZE + REEL_CELL_GAP;
    this.symbols = [];
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const column: SymbolView[] = [];
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const x = (col - (BOARD_COLUMNS - 1) / 2) * pitch;
        const y = ((BOARD_ROWS - 1) / 2 - row) * pitch;
        const node = createUiNode(`Symbol_${col}_${row}`, this.node, REEL_CELL_SIZE, REEL_CELL_SIZE, x, y);
        const view = node.addComponent(SymbolView);
        view.build(REEL_CELL_SIZE);
        column.push(view);
      }
      this.symbols.push(column);
    }
  }

  /** 設定盤面（grid[欄][列]）；bet 用於 MONEY 顯示金額 */
  setGrid(grid: Cell[][], bet: number = DEFAULT_BET): void {
    if (!this.built) {
      this.build();
    }
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const cell = grid[col]?.[row];
        if (!cell) {
          continue;
        }
        this.symbols[col][row].setSymbol(cell, bet);
      }
    }
  }

  getSymbolView(col: number, row: number): SymbolView | null {
    if (!this.built || col < 0 || col >= BOARD_COLUMNS || row < 0 || row >= BOARD_ROWS) {
      return null;
    }
    return this.symbols[col][row];
  }

  clearHighlights(): void {
    for (const column of this.symbols) {
      for (const view of column) {
        view.setHighlight(false);
      }
    }
  }
}
