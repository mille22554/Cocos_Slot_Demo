// 5×3 老虎機入口元件（prefab 參照）：onLoad 只做綁定與初始顯示，不建立靜態 UI 節點
import { _decorator, Component, Label, ResolutionPolicy, view } from 'cc';
import {
  BET_LEVELS,
  BOARD_COLUMNS,
  BOARD_ROWS,
  DEFAULT_BET,
  INITIAL_BALANCE,
  LINE_BET_DIVISOR,
} from '../common/slot53Config';
import type { SymbolId } from '../common/slot53Config';
import { formatAmount } from '../common/uiKit';
import type { Cell } from '../server/types';
import { ControlBar } from './ControlBar';
import { FreeGamePanel } from './FreeGamePanel';
import type { FreeGameDisplayInfo } from './FreeGamePanel';
import { HelpOverlay } from './HelpOverlay';
import { ReelView } from './ReelView';
import { SymbolLibrary } from './SymbolLibrary';
import { TopBar } from './TopBar';

const { ccclass, property } = _decorator;

export const DESIGN_WIDTH = 1280;
export const DESIGN_HEIGHT = 720;

@ccclass('Slot53App')
export class Slot53App extends Component {
  @property(TopBar) topBar: TopBar | null = null;
  @property(ControlBar) controlBar: ControlBar | null = null;
  @property(ReelView) reelView: ReelView | null = null;
  @property(FreeGamePanel) freeGamePanel: FreeGamePanel | null = null;
  @property(HelpOverlay) helpOverlay: HelpOverlay | null = null;
  @property(SymbolLibrary) symbolLibrary: SymbolLibrary | null = null;
  // 右側「下注資訊」卡上的兩個數值標籤（Main scene 指派）
  @property(Label) betInfoBetLabel: Label | null = null;
  @property(Label) betInfoLineBetLabel: Label | null = null;

  private betIndex = 0;
  private currentBet = DEFAULT_BET;

  onLoad(): void {
    view.setDesignResolutionSize(DESIGN_WIDTH, DESIGN_HEIGHT, ResolutionPolicy.SHOW_ALL);

    const defaultIndex = BET_LEVELS.indexOf(DEFAULT_BET);
    this.betIndex = defaultIndex >= 0 ? defaultIndex : 0;
    this.currentBet = BET_LEVELS[this.betIndex];

    this.topBar?.setBalance(INITIAL_BALANCE);
    this.topBar?.setWin(0);

    this.controlBar?.setHandlers({
      onBetMinus: () => this.changeBet(-1),
      onBetPlus: () => this.changeBet(1),
      onHelp: () => this.openHelp(),
      onStart: () => this.handleStartPress(),
      onAuto: () => this.handleAutoPress(),
    });

    this.helpOverlay?.setup(() => {
      this.controlBar?.setInteractionLocked(false);
    });

    this.freeGamePanel?.setInfo(null);

    // 步驟 2.5 仍顯示一組固定示範盤面（尚未串假後端）
    if (this.reelView) {
      if (!this.reelView.symbolLibrary) {
        this.reelView.symbolLibrary = this.symbolLibrary;
      }
      this.reelView.setGrid(buildDemoGrid(), this.currentBet);
    }

    this.syncBet();
  }

  /** 供後續步驟更新右側免費遊戲資訊；傳 null 隱藏 */
  setFreeGameInfo(info: FreeGameDisplayInfo | null): void {
    this.freeGamePanel?.setInfo(info);
  }

  getCurrentBet(): number {
    return this.currentBet;
  }

  private openHelp(): void {
    if (!this.helpOverlay || this.helpOverlay.isOpen()) {
      return;
    }
    this.controlBar?.setInteractionLocked(true);
    this.helpOverlay.open();
  }

  private changeBet(delta: number): void {
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    const nextIndex = this.betIndex + delta;
    if (nextIndex < 0 || nextIndex >= BET_LEVELS.length) {
      return;
    }
    this.betIndex = nextIndex;
    this.currentBet = BET_LEVELS[nextIndex];
    this.syncBet();
  }

  private syncBet(): void {
    const atMin = this.betIndex <= 0;
    const atMax = this.betIndex >= BET_LEVELS.length - 1;
    this.topBar?.setBet(this.currentBet);
    if (this.betInfoBetLabel) {
      this.betInfoBetLabel.string = formatAmount(this.currentBet);
    }
    if (this.betInfoLineBetLabel) {
      this.betInfoLineBetLabel.string = formatAmount(this.currentBet / LINE_BET_DIVISOR);
    }
    this.controlBar?.setBetDisplay(this.currentBet, atMin, atMax);
  }

  private handleStartPress(): void {
    // 步驟 2.5 尚未串假後端、不做轉輪演出（步驟 3 才接上）
  }

  private handleAutoPress(): void {
    // 同上
  }
}

function buildDemoGrid(): Cell[][] {
  const rowSymbols: SymbolId[][] = [
    ['PLANET', 'SHIP', 'ROVER', 'DRILL', 'CRYSTAL'],
    ['GOLD', 'SILVER', 'COPPER', 'WILD', 'SCATTER'],
    ['MONEY', 'PLANET', 'SHIP', 'ROVER', 'MONEY'],
  ];
  const grid: Cell[][] = [];
  for (let col = 0; col < BOARD_COLUMNS; col += 1) {
    const column: Cell[] = [];
    for (let row = 0; row < BOARD_ROWS; row += 1) {
      const symbol = rowSymbols[row][col];
      if (symbol === 'MONEY') {
        column.push({
          symbol: 'MONEY',
          moneyMultiplier: row === 2 && col === 0 ? 5 : 1,
        });
      } else {
        column.push({ symbol });
      }
    }
    grid.push(column);
  }
  return grid;
}
