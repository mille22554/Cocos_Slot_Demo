// 5×3 老虎機入口元件：onLoad 以程式建立全部靜態 UI（本步驟不串假後端、不做轉輪演出）
import {
  _decorator,
  Component,
  Graphics,
  Layers,
  ResolutionPolicy,
  UITransform,
  view,
} from 'cc';
import type { Label, Node } from 'cc';
import {
  BET_LEVELS,
  BOARD_COLUMNS,
  BOARD_ROWS,
  DEFAULT_BET,
  INITIAL_BALANCE,
  LINE_BET_DIVISOR,
  LINE_COUNT,
} from '../common/slot53Config';
import type { SymbolId } from '../common/slot53Config';
import { THEME } from '../common/theme';
import {
  createLabel,
  createPanel,
  createUiNode,
  formatAmount,
  hexColor,
} from '../common/uiKit';
import type { Cell } from '../server/types';
import { ControlBar } from './ControlBar';
import { FreeGamePanel } from './FreeGamePanel';
import type { FreeGameDisplayInfo } from './FreeGamePanel';
import { HelpOverlay } from './HelpOverlay';
import { ReelView, reelGridHeight, reelGridWidth } from './ReelView';
import { TopBar } from './TopBar';

const { ccclass } = _decorator;

export const DESIGN_WIDTH = 1280;
export const DESIGN_HEIGHT = 720;

const TOP_BAR_HEIGHT = 76;
const TOP_BAR_CENTER_Y = DESIGN_HEIGHT / 2 - TOP_BAR_HEIGHT / 2;
const REEL_FRAME_PADDING = 18;
const REEL_CENTER_X = -142;
const REEL_CENTER_Y = 17;
const SIDEBAR_WIDTH = 260;
const SIDEBAR_CENTER_X = DESIGN_WIDTH / 2 - 24 - SIDEBAR_WIDTH / 2;
const SIDEBAR_HEIGHT = 502;
const CONTROL_BAR_HEIGHT = 104;
const CONTROL_BAR_CENTER_Y = -DESIGN_HEIGHT / 2 + CONTROL_BAR_HEIGHT / 2;

@ccclass('Slot53App')
export class Slot53App extends Component {
  private topBar!: TopBar;
  private reelView!: ReelView;
  private controlBar!: ControlBar;
  private helpOverlay!: HelpOverlay;
  private freeGamePanel!: FreeGamePanel;
  private betInfoBetLabel!: Label;
  private betInfoLineLabel!: Label;
  private betIndex = 0;
  private currentBet = DEFAULT_BET;

  onLoad(): void {
    const defaultIndex = BET_LEVELS.indexOf(DEFAULT_BET);
    this.betIndex = defaultIndex >= 0 ? defaultIndex : 0;
    this.currentBet = BET_LEVELS[this.betIndex];

    view.setDesignResolutionSize(DESIGN_WIDTH, DESIGN_HEIGHT, ResolutionPolicy.SHOW_ALL);
    this.prepareRoot();
    this.buildUi();
  }

  /** 供後續步驟更新右側免費遊戲資訊；傳 null 隱藏 */
  setFreeGameInfo(info: FreeGameDisplayInfo | null): void {
    this.freeGamePanel.setInfo(info);
  }

  getCurrentBet(): number {
    return this.currentBet;
  }

  private prepareRoot(): void {
    this.node.layer = Layers.Enum.UI_2D;
    const transform = this.node.getComponent(UITransform) ?? this.node.addComponent(UITransform);
    transform.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
    transform.setAnchorPoint(0.5, 0.5);
  }

  private buildUi(): void {
    this.buildBackground();
    this.buildTopBar();
    this.buildReels();
    this.buildSidebar();
    this.buildControlBar();
    this.buildHelpOverlay();
    this.syncBet();
    this.setFreeGameInfo(null);
  }

  // ── 背景：深色星空（固定種子，每次開啟相同）────────────────
  private buildBackground(): void {
    const bg = createUiNode('Background', this.node, DESIGN_WIDTH, DESIGN_HEIGHT, 0, 0);
    const graphics = bg.addComponent(Graphics);

    graphics.fillColor = hexColor(THEME.background);
    graphics.rect(-DESIGN_WIDTH / 2, -DESIGN_HEIGHT / 2, DESIGN_WIDTH, DESIGN_HEIGHT);
    graphics.fill();

    // 固定種子的簡單 LCG，確保星點位置每次相同
    let state = 0x5f3759df;
    const rand = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const starColors = THEME.starColors;
    for (let i = 0; i < 220; i += 1) {
      const x = (rand() - 0.5) * DESIGN_WIDTH;
      const y = (rand() - 0.5) * DESIGN_HEIGHT;
      const radius = 0.6 + rand() * 2.1;
      const alpha = 70 + Math.floor(rand() * 150);
      const starColor = starColors[Math.floor(rand() * starColors.length)];
      graphics.fillColor = hexColor(starColor, alpha);
      graphics.circle(x, y, radius);
      graphics.fill();
    }
  }

  // ── 上方列 ──────────────────────────────────────────────
  private buildTopBar(): void {
    const node = createUiNode('TopBar', this.node, DESIGN_WIDTH, TOP_BAR_HEIGHT, 0, TOP_BAR_CENTER_Y);
    createPanel(
      node,
      'TopBarBg',
      DESIGN_WIDTH - 24,
      TOP_BAR_HEIGHT,
      0,
      0,
      THEME.panel,
      THEME.panelBorder,
      20,
      2,
    );
    this.topBar = node.addComponent(TopBar);
    this.topBar.build();
    this.topBar.setBalance(INITIAL_BALANCE);
    this.topBar.setWin(0);
  }

  // ── 中央偏左：機台外框 + 5×3 轉輪區 ───────────────────────
  private buildReels(): void {
    const gridWidth = reelGridWidth();
    const gridHeight = reelGridHeight();
    const frameWidth = gridWidth + REEL_FRAME_PADDING * 2;
    const frameHeight = gridHeight + REEL_FRAME_PADDING * 2;

    createPanel(
      this.node,
      'ReelFrame',
      frameWidth,
      frameHeight,
      REEL_CENTER_X,
      REEL_CENTER_Y,
      THEME.frameBg,
      THEME.frameBorder,
      28,
      5,
    );

    const reelNode = createUiNode('ReelView', this.node, gridWidth, gridHeight, REEL_CENTER_X, REEL_CENTER_Y);
    this.reelView = reelNode.addComponent(ReelView);
    this.reelView.build();
    this.reelView.setGrid(buildDemoGrid(), this.currentBet);
  }

  // ── 右側欄：免費遊戲面板（預設隱藏）+ 下注資訊 ────────────
  private buildSidebar(): void {
    const sidebar = createUiNode(
      'Sidebar',
      this.node,
      SIDEBAR_WIDTH,
      SIDEBAR_HEIGHT,
      SIDEBAR_CENTER_X,
      REEL_CENTER_Y,
    );

    const freePanelHeight = 224;
    const freeNode = createUiNode(
      'FreeGamePanel',
      sidebar,
      SIDEBAR_WIDTH,
      freePanelHeight,
      0,
      SIDEBAR_HEIGHT / 2 - freePanelHeight / 2,
    );
    this.freeGamePanel = freeNode.addComponent(FreeGamePanel);
    this.freeGamePanel.build();

    const infoCard = createPanel(
      sidebar,
      'BetInfoCard',
      SIDEBAR_WIDTH,
      220,
      0,
      -112,
      THEME.panelAlt,
      THEME.panelBorder,
      18,
      2,
    );
    createLabel(infoCard.node, '下注資訊', {
      name: 'BetInfoTitle',
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 220,
      height: 28,
      x: 0,
      y: 78,
      align: 'left',
      valign: 'center',
    });
    this.betInfoBetLabel = this.createInfoRow(infoCard.node, '目前下注', 34);
    this.betInfoLineLabel = this.createInfoRow(infoCard.node, '線注（每線）', -8);
    this.createInfoRow(infoCard.node, '賠付線', -50).string = `${LINE_COUNT} 條`;
    createLabel(
      infoCard.node,
      `線注 = 總下注 ÷ ${LINE_BET_DIVISOR}\n左起連續 3 個以上相同符號派彩`,
      {
        name: 'BetInfoNote',
        fontSize: 13,
        lineHeight: 17,
        color: THEME.textMuted,
        width: 220,
        height: 38,
        x: 0,
        y: -86,
        align: 'left',
        valign: 'top',
        wrap: true,
      },
    );
  }

  private createInfoRow(parent: Node, name: string, y: number): Label {
    createLabel(parent, name, {
      name: `${name}Name`,
      fontSize: 15,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 120,
      height: 24,
      x: -58,
      y,
      align: 'left',
      valign: 'center',
    });
    return createLabel(parent, '-', {
      name: `${name}Value`,
      fontSize: 20,
      lineHeight: 24,
      color: THEME.textPrimary,
      width: 90,
      height: 26,
      x: 72,
      y,
      align: 'right',
      valign: 'center',
    });
  }

  // ── 下方操作列 ──────────────────────────────────────────
  private buildControlBar(): void {
    const node = createUiNode(
      'ControlBar',
      this.node,
      DESIGN_WIDTH,
      CONTROL_BAR_HEIGHT,
      0,
      CONTROL_BAR_CENTER_Y,
    );
    createPanel(
      node,
      'ControlBarBg',
      DESIGN_WIDTH - 24,
      CONTROL_BAR_HEIGHT,
      0,
      0,
      THEME.panel,
      THEME.panelBorder,
      20,
      2,
    );
    this.controlBar = node.addComponent(ControlBar);
    this.controlBar.build({
      onBetMinus: () => this.changeBet(-1),
      onBetPlus: () => this.changeBet(1),
      onHelp: () => this.openHelp(),
      onStart: () => this.handleStartPress(),
      onAuto: () => this.handleAutoPress(),
    });
  }

  // ── 說明彈窗 ────────────────────────────────────────────
  private buildHelpOverlay(): void {
    const node = createUiNode('HelpOverlay', this.node, DESIGN_WIDTH, DESIGN_HEIGHT, 0, 0);
    this.helpOverlay = node.addComponent(HelpOverlay);
    this.helpOverlay.build(() => {
      this.controlBar.setInteractionLocked(false);
    });
  }

  private openHelp(): void {
    if (!this.helpOverlay || this.helpOverlay.isOpen()) {
      return;
    }
    this.controlBar.setInteractionLocked(true);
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
    this.topBar.setBet(this.currentBet);
    this.betInfoBetLabel.string = formatAmount(this.currentBet);
    this.betInfoLineLabel.string = formatAmount(this.currentBet / LINE_BET_DIVISOR);
    this.controlBar.setBetDisplay(this.currentBet, atMin, atMax);
  }

  private handleStartPress(): void {
    // 步驟 2 只顯示按壓回饋，不串假後端、不做轉輪演出（步驟 3 才接上）
  }

  private handleAutoPress(): void {
    // 同上：本步不動作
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
