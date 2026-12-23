// 轉輪區：用 Symbol prefab 動態實例化 5 欄 × 3 列 SymbolView
import { _decorator, Component, instantiate, Node, Prefab } from 'cc';
import type { Cell } from '../server/types';
import { BOARD_COLUMNS, BOARD_ROWS, DEFAULT_BET } from '../common/slot53Config';
import { SymbolLibrary } from './SymbolLibrary';
import { SymbolView } from './SymbolView';

const { ccclass, property } = _decorator;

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
  @property(Prefab) symbolPrefab: Prefab | null = null;
  @property(Node) columnsRoot: Node | null = null;
  @property(SymbolLibrary) symbolLibrary: SymbolLibrary | null = null;

  private symbols: SymbolView[][] = [];
  private built = false;

  /** 動態實例化 5×3 Symbol prefab（editor 不預先放格子） */
  ensureBuilt(): boolean {
    if (this.built) {
      return true;
    }
    if (!this.symbolPrefab) {
      console.warn('[ReelView] symbolPrefab 尚未指派');
      return false;
    }
    const root = this.columnsRoot ?? this.node;
    const pitch = REEL_CELL_SIZE + REEL_CELL_GAP;
    const nextSymbols: SymbolView[][] = [];

    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const column: SymbolView[] = [];
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const node = instantiate(this.symbolPrefab);
        root.addChild(node);
        const x = (col - (BOARD_COLUMNS - 1) / 2) * pitch;
        const y = ((BOARD_ROWS - 1) / 2 - row) * pitch;
        node.setPosition(x, y, 0);
        const view = node.getComponent(SymbolView);
        if (!view) {
          console.warn('[ReelView] symbolPrefab 根節點缺少 SymbolView 元件');
          return false;
        }
        column.push(view);
      }
      nextSymbols.push(column);
    }

    this.symbols = nextSymbols;
    this.built = true;
    return true;
  }

  /** 設定盤面（grid[欄][列]）；圖示向 SymbolLibrary 取；bet 用於 MONEY 顯示金額 */
  setGrid(grid: Cell[][], bet: number = DEFAULT_BET): void {
    if (!this.ensureBuilt()) {
      return;
    }
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const cell = grid[col]?.[row];
        if (!cell) {
          continue;
        }
        const frame = this.symbolLibrary ? this.symbolLibrary.getFrame(cell.symbol) : null;
        this.symbols[col][row].setSymbol(cell, frame, bet);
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
