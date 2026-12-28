// 轉輪區：每欄一條符號帶（Symbol prefab 物件池），向下滾動、依序停輪、小幅回彈
// 單一盤面 Mask（BoardMask）只裁切轉動中的輪帶；期待能量通道所有光效以 PNG Sprite 放在 Mask 外的 Effects 特效層
import {
  _decorator,
  Color,
  Component,
  instantiate,
  Layers,
  Mask,
  Node,
  Prefab,
  Sorting2D,
  Sprite,
  SpriteFrame,
  UITransform,
} from 'cc';
import type { Cell } from '../server/types';
import { BOARD_COLUMNS, BOARD_ROWS, DEFAULT_BET, SYMBOL_IDS } from '../common/slot53Config';
import { advanceStrip, createStripState, planSpinStart, planStop, quickStopPlan } from '../common/reelStrip';
import type { StripState } from '../common/reelStrip';
import { AnticipationFxTimeline, anticipationStopEase } from '../common/anticipation';
import type { AnticipationViewState } from '../common/anticipation';
import { SPEED_PROFILES } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';
import { SymbolLibrary } from './SymbolLibrary';
import { SymbolView } from './SymbolView';

const { ccclass, property } = _decorator;

export const REEL_CELL_SIZE = 150;
export const REEL_CELL_GAP = 8;
export const REEL_PITCH = REEL_CELL_SIZE + REEL_CELL_GAP;
const STRIP_LENGTH = 8; // 3 可見列 + 上下緩衝，物件池重用
const OFFSCREEN_LIMIT = reelGridHeight() / 2 + REEL_CELL_SIZE / 2; // 308：格子中心超出即完全在可視區外
const STOP_EXTRA_TURNS = 4; // 正常停輪前至少再轉 4 格，確保最終符號在可視區上方（delta > 3*pitch）

// ── Scatter 能量通道（PNG Sprite 分層，收在盤面內緣、不被盤面 Mask 裁切）──
const FX_GRID_HALF_W = reelGridWidth() / 2; // 391
const FX_GRID_HALF_H = reelGridHeight() / 2; // 233
const FX_CHANNEL_HALF_W = 66; // 光幕半寬（總寬 132 < 欄寬 150）
const FX_CURTAIN_HALF_H = 225; // 光幕半高（466 內縮上下各 8）
const FX_RAIL_OFFSET = REEL_CELL_SIZE / 2 + REEL_CELL_GAP / 2; // 79：靠欄間縫隙
const FX_RAIL_HALF_H = 214; // 軌道上下端點
const FX_RAIL_EDGE_LIMIT = FX_GRID_HALF_W - 10; // 381：外側軌維持全程直線並收在盤面內緣（含 20px 彗星寬）
const FX_PORT_Y = 220; // 上下投射光口中心（含光暈仍在 233 內）
const FX_ARC_BODY_RADIUS = 62; // 引力連線起點在 SCATTER 本體外（0.78 縮圖視覺半徑約 53px）
const FX_ARC_SEGMENTS = 10; // 每條弧線分母段數
const FX_ARC_POOL = 2 * FX_ARC_SEGMENTS; // 最多 2 顆已停 SCATTER → 2 條弧線
const FX_PARTICLE_COUNT = 12; // 單欄同時上限 ≤12 顆星塵
const FX_STREAK_COUNT = 10;
const FX_RAIL_SEGMENTS = 12;
const FX_COMET_POOL = 4; // 雙軌 × 最多 2 段
const FX_RAIL_THICKNESS = 14;
const FX_ARC_THICKNESS = 7;
const FX_COMET_WIDTH = 20;
const FX_PORT_WIDTH = 78;
const FX_PORT_HEIGHT = 22;
const FX_LAYER_CURTAIN = 195; // 光幕：欄容器 190 之上、符號 200 之下
const FX_LAYER_STREAKS = 196; // 速度紋（同屬光幕層）
const FX_LAYER_ARCS = 208; // 引力連線：普通符號之上、已停 SCATTER（220）之下
const FX_LAYER_BEAMS = 270; // 雙軌光束
const FX_LAYER_COMETS = 271; // 彗星光束
const FX_LAYER_PORTS = 272; // 投射光口
const FX_LAYER_PARTICLES = 274; // 粒子
const FX_LAYER_FLASH = 276; // 成功暖金閃光

interface FxPoint {
  x: number;
  y: number;
}

interface FxScatterPoint extends FxPoint {
  col: number;
  row: number;
}

interface FxParticleSeed {
  xFrac: number;
  yFrac: number;
  speed: number;
  sway: number;
  swaySpeed: number;
  phase: number;
  size: number;
  purple: boolean;
}

interface FxSprite {
  node: Node;
  sprite: Sprite;
  ui: UITransform;
}

interface AnticipationSyncOptions {
  /** 光效淡出時間（毫秒；≤0 立即熄滅，用於空檔淡出 ≤ 空檔長度與急速直接熄滅） */
  frameFadeMs?: number;
  /** 急停／強制中斷：0ms 硬復原光效、壓暗與脈動 */
  pulseInstant?: boolean;
}

export function reelGridWidth(): number {
  return BOARD_COLUMNS * REEL_CELL_SIZE + (BOARD_COLUMNS - 1) * REEL_CELL_GAP;
}

export function reelGridHeight(): number {
  return BOARD_ROWS * REEL_CELL_SIZE + (BOARD_ROWS - 1) * REEL_CELL_GAP;
}

interface StopAnim {
  from: number;
  to: number;
  elapsed: number;
  duration: number;
  finalCells: Cell[];
  bet: number;
  finalRows: number[];
  visibleRows: number[];
  resolve: () => void;
  /** 期待欄：前段中高速、尾段逐格煞車（不使用回彈） */
  anticipation: boolean;
  /** 急速檔的期待停輪：簡短單段減速 */
  turbo: boolean;
}

interface ColumnState {
  container: Node;
  symbols: SymbolView[];
  strip: StripState;
  spinning: boolean;
  /** 起轉錯開延遲（毫秒）；倒數到 0 才真正開始滾動 */
  startDelay: number;
  stop: StopAnim | null;
}

@ccclass('ReelView')
export class ReelView extends Component {
  @property(Prefab) symbolPrefab: Prefab | null = null;
  @property(Node) columnsRoot: Node | null = null;
  @property(SymbolLibrary) symbolLibrary: SymbolLibrary | null = null;
  @property(SpriteFrame) fxCurtainFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxWarmFlashFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxStreakFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxRailCyanFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxRailPurpleFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxArcFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxCometCyanFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxCometPurpleFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxPortFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxParticleCyanFrame: SpriteFrame | null = null;
  @property(SpriteFrame) fxParticlePurpleFrame: SpriteFrame | null = null;

  private columns: ColumnState[] = [];
  private rowViews: SymbolView[][] = [];
  private fxCurtainSprite: FxSprite | null = null;
  private fxWarmFlashSprite: FxSprite | null = null;
  private fxStreakSprites: FxSprite[] = [];
  private fxArcSprites: FxSprite[] = [];
  private fxRailSprites: FxSprite[] = [];
  private fxCometSprites: FxSprite[] = [];
  private fxPortSprites: FxSprite[] = [];
  private fxParticleSprites: FxSprite[] = [];
  private fxAllNodes: Node[] = [];
  private fxTimeline = new AnticipationFxTimeline();
  /** 旁路音效回呼：正常逐欄停輪完成（不含急停 snap） */
  private columnStopCallback: ((col: number, cells: readonly Cell[]) => void) | null = null;
  private fxParticleSeeds: FxParticleSeed[] = [];
  private fxSettled: boolean[] = [];
  private fxTime = 0;
  private fxDrawn = false;
  private anticipationOn = false;
  private anticipationFocusCol = -1;
  private anticipationStrong = false;
  private built = false;
  private spinSpeed = 1600;
  private currentBet = DEFAULT_BET;

  /** 動態實例化 5 欄符號帶（editor 不預先放格子） */
  ensureBuilt(): boolean {
    if (this.built) {
      return true;
    }
    if (!this.symbolPrefab) {
      console.warn('[ReelView] symbolPrefab 尚未指派');
      return false;
    }
    const root = this.columnsRoot ?? this.node;
    const pitch = REEL_PITCH;
    const nextColumns: ColumnState[] = [];
    const nextRowViews: SymbolView[][] = [];

    // 單一盤面 Mask（BoardMask）：貼準盤面內緣 782×466；5 欄搬入其子樹，BoardMask 位於 (0,0)
    // 維持各欄局部座標公式不變（世界座標不變，星幣飛行起點亦不受影響）；Effects 留在 Mask 外
    const boardMaskNode = new Node('BoardMask');
    boardMaskNode.layer = Layers.Enum.UI_2D;
    const boardMaskUi = boardMaskNode.addComponent(UITransform);
    boardMaskUi.setContentSize(reelGridWidth(), reelGridHeight());
    boardMaskUi.setAnchorPoint(0.5, 0.5);
    boardMaskNode.setPosition(0, 0, 0);
    root.addChild(boardMaskNode);
    const boardMask = boardMaskNode.addComponent(Mask);
    boardMask.type = Mask.Type.GRAPHICS_RECT;
    const boardMaskSorting = boardMaskNode.addComponent(Sorting2D);
    boardMaskSorting.sortingLayer = 0;
    boardMaskSorting.sortingOrder = 190;

    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const container = new Node(`Column_${col}`);
      container.layer = Layers.Enum.UI_2D;
      const ui = container.addComponent(UITransform);
      ui.setContentSize(REEL_CELL_SIZE, reelGridHeight());
      ui.setAnchorPoint(0.5, 0.5);
      container.setPosition((col - (BOARD_COLUMNS - 1) / 2) * pitch, 0, 0);
      boardMaskNode.addChild(container);
      const containerSorting = container.addComponent(Sorting2D);
      containerSorting.sortingLayer = 0;
      containerSorting.sortingOrder = 190;

      const symbols: SymbolView[] = [];
      for (let i = 0; i < STRIP_LENGTH; i += 1) {
        const node = instantiate(this.symbolPrefab);
        container.addChild(node);
        const view = node.getComponent(SymbolView);
        if (!view) {
          console.warn('[ReelView] symbolPrefab 根節點缺少 SymbolView 元件');
          return false;
        }
        node.setPosition(0, (1 - i) * pitch, 0);
        node.active = i < BOARD_ROWS;
        symbols.push(view);
      }
      nextColumns.push({
        container,
        symbols,
        strip: createStripState(STRIP_LENGTH),
        spinning: false,
        startDelay: 0,
        stop: null,
      });
      nextRowViews.push([symbols[0], symbols[1], symbols[2]]);
    }

    // 特效層：不在任何 Mask 之下，垂直能量通道以 PNG Sprite 分層配置
    const effects = new Node('Effects');
    effects.layer = Layers.Enum.UI_2D;
    const effectsUi = effects.addComponent(UITransform);
    effectsUi.setContentSize(reelGridWidth(), reelGridHeight());
    effectsUi.setAnchorPoint(0.5, 0.5);
    effects.setPosition(0, 0, 0);
    root.addChild(effects);
    this.buildFxSprites(effects);

    this.columns = nextColumns;
    this.rowViews = nextRowViews;
    this.built = true;
    return true;
  }

  private buildFxSprites(parent: Node): void {
    this.fxCurtainSprite = this.createFxSprite(parent, 'FxCurtain', this.fxCurtainFrame, FX_LAYER_CURTAIN);
    this.fxWarmFlashSprite = this.createFxSprite(parent, 'FxWarmFlash', this.fxWarmFlashFrame, FX_LAYER_FLASH);
    for (let i = 0; i < FX_STREAK_COUNT; i += 1) {
      this.fxStreakSprites.push(
        this.createFxSprite(parent, `FxStreak_${i}`, this.fxStreakFrame, FX_LAYER_STREAKS),
      );
    }
    for (let i = 0; i < FX_ARC_POOL; i += 1) {
      this.fxArcSprites.push(this.createFxSprite(parent, `FxArc_${i}`, this.fxArcFrame, FX_LAYER_ARCS, 0, 0.5));
    }
    for (let i = 0; i < FX_RAIL_SEGMENTS * 2; i += 1) {
      this.fxRailSprites.push(
        this.createFxSprite(parent, `FxRail_${i}`, this.fxRailCyanFrame, FX_LAYER_BEAMS, 0, 0.5),
      );
    }
    for (let i = 0; i < FX_COMET_POOL; i += 1) {
      this.fxCometSprites.push(
        this.createFxSprite(parent, `FxComet_${i}`, this.fxCometCyanFrame, FX_LAYER_COMETS, 0.5, 0),
      );
    }
    for (let i = 0; i < 2; i += 1) {
      this.fxPortSprites.push(this.createFxSprite(parent, `FxPort_${i}`, this.fxPortFrame, FX_LAYER_PORTS));
    }
    for (let i = 0; i < FX_PARTICLE_COUNT; i += 1) {
      this.fxParticleSprites.push(
        this.createFxSprite(parent, `FxParticle_${i}`, this.fxParticleCyanFrame, FX_LAYER_PARTICLES),
      );
    }
    this.fxParticleSeeds = createFxParticleSeeds();
    this.fxSettled = new Array<boolean>(BOARD_COLUMNS).fill(false);
  }

  private createFxSprite(
    parent: Node,
    name: string,
    frame: SpriteFrame | null,
    sortingOrder: number,
    ax = 0.5,
    ay = 0.5,
  ): FxSprite {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(ax, ay);
    ui.setContentSize(1, 1);
    const sprite = node.addComponent(Sprite);
    sprite.type = Sprite.Type.SIMPLE;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
    sprite.color = new Color(255, 255, 255, 255);
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = sortingOrder;
    node.active = false;
    parent.addChild(node);
    this.fxAllNodes.push(node);
    return { node, sprite, ui };
  }

  onDestroy(): void {
    // 避免 await 中的停輪 Promise 永遠不 settle
    for (const c of this.columns) {
      if (c.stop) {
        const st = c.stop;
        c.stop = null;
        st.resolve();
      }
      c.spinning = false;
      c.startDelay = 0;
    }
    this.fxTimeline.clearImmediate();
    this.fxCurtainSprite = null;
    this.fxWarmFlashSprite = null;
    this.fxStreakSprites = [];
    this.fxArcSprites = [];
    this.fxRailSprites = [];
    this.fxCometSprites = [];
    this.fxPortSprites = [];
    this.fxParticleSprites = [];
    this.fxAllNodes = [];
    this.fxDrawn = false;
    this.anticipationOn = false;
    this.anticipationFocusCol = -1;
    this.anticipationStrong = false;
    this.built = false;
  }

  /** 設定盤面（grid[欄][列]）；圖示向 SymbolLibrary 取；bet 用於 MONEY 顯示金額 */
  setGrid(grid: Cell[][], bet: number = DEFAULT_BET): void {
    if (!this.ensureBuilt()) {
      return;
    }
    this.clearHighlights();
    this.clearAnticipationImmediate();
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      this.snapColumn(col, grid[col] ?? [], bet);
    }
  }

  /**
   * 開始轉動：可見 3 格保持原樣直接捲動，新符號由上方捲入；
   * 起轉錯開與捲動速度由 speedTiers 三段檔位表決定（快／急速錯開為 0）
   */
  startSpin(bet: number = DEFAULT_BET, speedTier: SpeedTier = 0): void {
    if (!this.ensureBuilt()) {
      return;
    }
    this.currentBet = bet;
    const profile = SPEED_PROFILES[speedTier];
    this.spinSpeed = profile.reelSpinSpeed;
    const staggerMs = profile.startStaggerMs;
    this.clearHighlights();
    this.clearAnticipationImmediate();
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const c = this.columns[col];
      if (c.stop) {
        c.stop.resolve();
        c.stop = null;
      }
      // 目前可見列（row 0..2）的 SymbolView 保持內容不變，搬到新輪帶索引 0..2
      const visibleViews: SymbolView[] = [];
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        visibleViews.push(this.rowViews[col]?.[row] ?? c.symbols[row]);
      }
      const visibleSlots = visibleViews.map((view) => c.symbols.indexOf(view));
      const plan = planSpinStart(visibleSlots, STRIP_LENGTH);
      const oldSymbols = c.symbols;
      c.symbols = plan.viewOrder.map((oldIndex) => oldSymbols[oldIndex]);
      c.strip = plan.strip;
      // 第一欄立即起轉，後續欄由 update 倒數 startDelay 到 0 才起轉，形成波浪
      c.startDelay = col * staggerMs;
      c.spinning = c.startDelay <= 0;
      for (let i = 0; i < STRIP_LENGTH; i += 1) {
        const view = c.symbols[i];
        view.node.active = true;
        if (i >= BOARD_ROWS) {
          // 緩衝槽（目前位於盤面下方，起轉後回收至上方）先放裝飾符號，不覆蓋可見列
          this.setSymbolAt(view, this.randomCell(), bet);
        }
        view.node.setPosition(0, (1 - i) * REEL_PITCH, 0);
      }
      this.rowViews[col] = c.symbols.slice(0, BOARD_ROWS);
    }
  }

  /** 指定欄停輪：停輪開始即把 grid 該欄排進停輪位置，動畫結束可見 3 格正好是 cells */
  stopColumn(
    col: number,
    cells: Cell[],
    bet: number,
    durationMs: number,
    anticipation = false,
    turbo = false,
  ): Promise<void> {
    if (!this.ensureBuilt()) {
      return Promise.resolve();
    }
    const c = this.columns[col];
    if (!c) {
      return Promise.resolve();
    }
    if (c.stop) {
      c.stop.resolve();
      c.stop = null;
    }
    if (!c.spinning) {
      // 尚未起轉（起轉錯開延遲中）或已停輪：直接對齊結果，不留下 pending 動畫
      this.snapColumn(col, cells, bet);
      return Promise.resolve();
    }
    const pitch = REEL_PITCH;
    const plan = planStop(c.strip, pitch, STRIP_LENGTH, STOP_EXTRA_TURNS, OFFSCREEN_LIMIT, BOARD_ROWS);
    c.strip.indices = plan.indices;
    for (let i = 0; i < STRIP_LENGTH; i += 1) {
      const row = plan.finalRows[i];
      if (row >= 0) {
        const cell = cells[row] ?? this.randomCell();
        this.setSymbolAt(c.symbols[i], cell, bet);
        const y = (1 - plan.indices[i]) * pitch - c.strip.scroll;
        c.symbols[i].node.active = true;
        c.symbols[i].node.setPosition(0, y, 0);
      }
      this.refreshAnticipationView(col, c.symbols[i]);
    }

    return new Promise((resolve) => {
      c.stop = {
        from: c.strip.scroll,
        to: plan.targetScroll,
        elapsed: 0,
        duration: Math.max(1, durationMs),
        finalCells: cells,
        bet,
        finalRows: plan.finalRows,
        visibleRows: plan.visibleRows,
        resolve,
        anticipation,
        turbo,
      };
    });
  }

  /**
   * 急停立即落位（對照 sample 新版 snapToFrames）：直接寫入最終盤面，不播減速與彈跳。
   * - 清除期待框／壓暗／脈動與所有殘留符號 tween；
   * - 未停欄位（含起轉錯開中、正常停輪中、期待鏈中）全部對齊 grid；
   * - 已停妥欄位重新對齊確保最終盤面一致，pending 停輪 Promise 立即收尾。
   */
  snapToResult(grid: Cell[][], bet: number = DEFAULT_BET): Promise<void> {
    if (!this.ensureBuilt()) {
      return Promise.resolve();
    }
    this.clearAnticipationImmediate();
    this.clearHighlights();
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      this.snapColumn(col, grid[col] ?? [], bet);
    }
    return Promise.resolve();
  }

  /** 判斷欄位是否仍在轉動中（尚未停妥；接棒二次檢查用） */
  isColumnSpinning(col: number): boolean {
    if (!this.built || col < 0 || col >= BOARD_COLUMNS) {
      return false;
    }
    const c = this.columns[col];
    return !!c && c.spinning && !c.stop;
  }

  /**
   * 期待演出同步：垂直能量通道光效、聚光燈壓暗、已停 SCATTER 脈動與強階。
   * 正常空檔／落空／集滿走淡出與平滑復原；pulseInstant（急停／強制中斷）0ms 硬復原無殘留。
   */
  syncAnticipation(state: AnticipationViewState, opts: AnticipationSyncOptions = {}): void {
    if (!this.built) {
      return;
    }
    if (opts.pulseInstant) {
      this.clearAnticipationImmediate();
      return;
    }
    this.fxTimeline.sync(state, { fadeMs: opts.frameFadeMs });
    if (state.active) {
      this.anticipationOn = true;
      this.anticipationStrong = state.strong;
      this.anticipationFocusCol = state.frameCol;
      this.fxSettled = [...state.settled];
      this.applyAnticipationSpotlight();
    } else {
      this.anticipationOn = false;
      this.anticipationStrong = false;
      this.anticipationFocusCol = -1;
      this.applyAnticipationSpotlightOff(false);
    }
    this.updateFxSprites();
  }

  /** Slot53App 於 onLoad 掛接音效：正常逐欄停輪時回報最終欄位（不含急停 5 欄合併） */
  setColumnStopCallback(cb: ((col: number, cells: readonly Cell[]) => void) | null): void {
    this.columnStopCallback = cb;
  }

  /** 急停／強制中斷：0ms 中斷所有光效、transition 與 tween，壓暗／脈動／縮放全部硬復原 */
  clearAnticipationImmediate(): void {
    this.anticipationOn = false;
    this.anticipationStrong = false;
    this.anticipationFocusCol = -1;
    this.fxSettled = new Array<boolean>(BOARD_COLUMNS).fill(false);
    this.fxTimeline.clearImmediate();
    if (!this.built) {
      return;
    }
    this.applyAnticipationSpotlightOff(true);
    this.hideAllFxSprites();
  }

  /** 集滿第 3 顆：對停穩欄內的 SCATTER 符號播放單顆閃光 */
  flashScatterCells(col: number, rows: readonly number[]): void {
    if (!this.built) {
      return;
    }
    for (const row of rows) {
      const view = this.rowViews[col]?.[row] ?? null;
      view?.flashScatter();
    }
  }

  private applyAnticipationSpotlight(): void {
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const c = this.columns[col];
      if (!c) {
        continue;
      }
      for (const view of c.symbols) {
        this.refreshAnticipationView(col, view);
      }
    }
  }

  private applyAnticipationSpotlightOff(instant: boolean): void {
    for (const c of this.columns) {
      for (const view of c.symbols) {
        view.setAnticipationDim(0);
        view.setAnticipationPulse(false, false, instant);
        view.setAnticipationShrink(false, instant);
        view.setAnticipationElevated(false);
      }
    }
  }

  /** 依目前期待狀態更新單一 SymbolView（聚光燈壓暗／已停 SCATTER 脈動／聚焦微縮） */
  private refreshAnticipationView(col: number, view: SymbolView): void {
    if (!this.anticipationOn) {
      return;
    }
    const c = this.columns[col];
    if (!c) {
      return;
    }
    const isFocus = this.anticipationFocusCol === col;
    const symbol = view.getCell()?.symbol;
    const isScatter = symbol === 'SCATTER';
    const settled = !c.spinning && !c.stop && c.startDelay <= 0;
    if (isFocus) {
      view.setAnticipationElevated(false);
      view.setAnticipationShrink(true);
      view.setAnticipationDim(0);
      view.setAnticipationPulse(false, false);
      return;
    }
    view.setAnticipationShrink(false);
    if (isScatter) {
      view.setAnticipationDim(0);
      view.setAnticipationPulse(settled, this.anticipationStrong);
      view.setAnticipationElevated(settled);
      return;
    }
    view.setAnticipationElevated(false);
    view.setAnticipationDim(this.anticipationStrong ? 2 : 1);
    view.setAnticipationPulse(false, false);
  }

  // ── 期待垂直能量通道（PNG Sprite 更新）────────────────
  private updateAnticipationFx(dt: number): void {
    if (!this.built) {
      return;
    }
    if (!this.fxTimeline.hasResidual() && !this.fxDrawn) {
      return;
    }
    this.fxTime = (this.fxTime + dt) % 600;
    this.fxTimeline.tick(dt * 1000);
    this.updateFxSprites();
  }

  private updateFxSprites(): void {
    if (!this.built) {
      return;
    }
    if (!this.fxTimeline.hasResidual()) {
      if (this.fxDrawn) {
        this.hideAllFxSprites();
      }
      return;
    }
    const alpha = this.fxTimeline.getAlpha();
    const focusCol = this.fxTimeline.getFocusCol();
    const strong = this.fxTimeline.isStrong();
    this.updateFxCurtain(alpha, focusCol);
    this.updateFxStreaks(alpha, focusCol);
    this.updateFxArcs(alpha, focusCol);
    this.updateFxBeams(alpha, focusCol, strong);
    this.updateFxPorts(alpha, focusCol);
    this.updateFxParticles(alpha, focusCol, strong);
    this.updateFxFlash(this.fxTimeline.getFlashAlpha(), this.fxTimeline.getFlashCol());
    this.fxDrawn = true;
  }

  private hideAllFxSprites(): void {
    for (const node of this.fxAllNodes) {
      node.active = false;
    }
    this.fxDrawn = false;
  }

  private setFxSprite(
    fx: FxSprite | null,
    alpha: number,
    x: number,
    y: number,
    w: number,
    h: number,
    angleDeg = 0,
    frame?: SpriteFrame | null,
  ): void {
    if (!fx) {
      return;
    }
    if (alpha <= 0) {
      fx.node.active = false;
      return;
    }
    if (frame && fx.sprite.spriteFrame !== frame) {
      fx.sprite.spriteFrame = frame;
    }
    fx.node.active = true;
    fx.node.setPosition(x, y, 0);
    fx.node.angle = angleDeg;
    fx.ui.setContentSize(Math.max(0.1, w), Math.max(0.1, h));
    fx.sprite.color = fxSpriteColor(alpha);
  }

  private hideFxPool(pool: readonly FxSprite[], from: number): void {
    for (let i = from; i < pool.length; i += 1) {
      pool[i].node.active = false;
    }
  }

  private fxColumnCenter(col: number): number {
    return (col - (BOARD_COLUMNS - 1) / 2) * REEL_PITCH;
  }

  private fxRailX(col: number, side: 'left' | 'right'): number {
    let x = this.fxColumnCenter(col) + (side === 'left' ? -FX_RAIL_OFFSET : FX_RAIL_OFFSET);
    // 外側軌（含第 5 欄右軌）全程直線，不隨角落內縮；僅限制在盤面內緣
    return Math.max(-FX_RAIL_EDGE_LIMIT, Math.min(FX_RAIL_EDGE_LIMIT, x));
  }

  private fxRailPoint(col: number, side: 'left' | 'right', t: number): FxPoint {
    const y = FX_RAIL_HALF_H - t * FX_RAIL_HALF_H * 2;
    return { x: this.fxRailX(col, side), y };
  }

  private updateFxCurtain(alpha: number, col: number): void {
    const fx = this.fxCurtainSprite;
    if (!fx) {
      return;
    }
    if (col < 0 || alpha <= 0) {
      fx.node.active = false;
      return;
    }
    this.setFxSprite(
      fx,
      alpha,
      this.fxColumnCenter(col),
      0,
      FX_CHANNEL_HALF_W * 2,
      FX_CURTAIN_HALF_H * 2,
      0,
      this.fxCurtainFrame,
    );
  }

  private updateFxStreaks(alpha: number, col: number): void {
    if (col < 0 || alpha <= 0) {
      this.hideFxPool(this.fxStreakSprites, 0);
      return;
    }
    const cx = this.fxColumnCenter(col);
    const top = FX_CURTAIN_HALF_H - 8;
    const travel = top * 2;
    for (let k = 0; k < this.fxStreakSprites.length; k += 1) {
      const fx = this.fxStreakSprites[k];
      const frac = (((k * 0.61803398875 + 0.13) % 1) * 2 - 1) * (FX_CHANNEL_HALF_W - 12);
      const len = 14 + ((k * 29) % 22);
      const speed = 70 + ((k * 47) % 80);
      const phase = ((this.fxTime * speed + k * 73) % travel) / travel;
      const y = top - phase * travel;
      const width = 6 + (k % 3) * 1.5;
      const a = (0.55 + (k % 3) * 0.12) * alpha;
      this.setFxSprite(fx, a, cx + frac, y, width, len, 0, this.fxStreakFrame);
    }
    this.hideFxPool(this.fxStreakSprites, FX_STREAK_COUNT);
  }

  private collectFxSettledScatters(): FxScatterPoint[] {
    const out: FxScatterPoint[] = [];
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      if (!this.fxSettled[col]) {
        continue;
      }
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const cell = this.rowViews[col]?.[row]?.getCell();
        if (cell?.symbol === 'SCATTER') {
          out.push({ col, row, x: this.fxColumnCenter(col), y: (1 - row) * REEL_PITCH });
        }
      }
    }
    return out;
  }

  private sampleFxQuadratic(a: FxPoint, control: FxPoint, b: FxPoint, steps: number): FxPoint[] {
    const pts: FxPoint[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * a.x + 2 * mt * t * control.x + t * t * b.x,
        y: mt * mt * a.y + 2 * mt * t * control.y + t * t * b.y,
      });
    }
    return pts;
  }

  private buildFxArcPoints(
    src: FxScatterPoint,
    target: FxPoint,
    scatters: readonly FxScatterPoint[],
  ): FxPoint[] | null {
    const dx = target.x - src.x;
    const dy = target.y - src.y;
    const len = Math.hypot(dx, dy);
    if (len < FX_ARC_BODY_RADIUS + 10) {
      return null;
    }
    const ux = dx / len;
    const uy = dy / len;
    const start: FxPoint = { x: src.x + ux * FX_ARC_BODY_RADIUS, y: src.y + uy * FX_ARC_BODY_RADIUS };
    const mid: FxPoint = { x: (start.x + target.x) / 2, y: (start.y + target.y) / 2 };
    const px = -uy;
    const py = ux;
    const others = scatters.filter((p) => p !== src);
    const bows = [36, -36, 64, -64, 100, -100, 140, -140];
    let best: FxPoint[] | null = null;
    let bestClearance = -1;
    for (const bow of bows) {
      const control: FxPoint = { x: mid.x + px * bow, y: mid.y + py * bow };
      const pts = this.sampleFxQuadratic(start, control, target, FX_ARC_SEGMENTS);
      const inside = pts.every(
        (p) => Math.abs(p.x) <= FX_GRID_HALF_W - 4 && Math.abs(p.y) <= FX_GRID_HALF_H - 4,
      );
      if (!inside) {
        continue;
      }
      let clearance = Number.POSITIVE_INFINITY;
      for (const other of others) {
        for (const p of pts) {
          clearance = Math.min(clearance, Math.hypot(p.x - other.x, p.y - other.y));
        }
      }
      if (clearance >= FX_ARC_BODY_RADIUS + 8) {
        return pts;
      }
      if (clearance > bestClearance) {
        bestClearance = clearance;
        best = pts;
      }
    }
    return best;
  }

  private updateFxArcs(alpha: number, focusCol: number): void {
    if (focusCol < 0 || alpha <= 0 || !this.fxTimeline.isArcsOn()) {
      this.hideFxPool(this.fxArcSprites, 0);
      return;
    }
    const scatters = this.collectFxSettledScatters();
    const focusX = this.fxColumnCenter(focusCol);
    let idx = 0;
    for (const src of scatters) {
      const side: 'left' | 'right' = src.x < focusX ? 'left' : 'right';
      const targetY = Math.max(-FX_RAIL_HALF_H + 16, Math.min(FX_RAIL_HALF_H - 16, src.y));
      const target: FxPoint = { x: this.fxRailX(focusCol, side), y: targetY };
      const pts = this.buildFxArcPoints(src, target, scatters);
      if (!pts) {
        continue;
      }
      for (let seg = 0; seg < pts.length - 1; seg += 1) {
        if (idx >= this.fxArcSprites.length) {
          break;
        }
        const fx = this.fxArcSprites[idx];
        const pA = pts[seg];
        const pB = pts[seg + 1];
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.01) {
          fx.node.active = false;
          idx += 1;
          continue;
        }
        this.setFxSprite(
          fx,
          alpha * 0.9,
          pA.x,
          pA.y,
          len + 0.8,
          FX_ARC_THICKNESS,
          (Math.atan2(dy, dx) * 180) / Math.PI,
          this.fxArcFrame,
        );
        idx += 1;
      }
    }
    this.hideFxPool(this.fxArcSprites, idx);
  }

  private updateFxBeams(alpha: number, col: number, strong: boolean): void {
    if (col < 0 || alpha <= 0) {
      this.hideFxPool(this.fxRailSprites, 0);
      this.hideFxPool(this.fxCometSprites, 0);
      return;
    }
    const sides: ('left' | 'right')[] = ['left', 'right'];
    const railFrame = strong ? this.fxRailPurpleFrame : this.fxRailCyanFrame;
    let railIdx = 0;
    for (const side of sides) {
      for (let seg = 0; seg < FX_RAIL_SEGMENTS; seg += 1) {
        if (railIdx >= this.fxRailSprites.length) {
          break;
        }
        const fx = this.fxRailSprites[railIdx];
        railIdx += 1;
        const pA = this.fxRailPoint(col, side, seg / FX_RAIL_SEGMENTS);
        const pB = this.fxRailPoint(col, side, (seg + 1) / FX_RAIL_SEGMENTS);
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const len = Math.hypot(dx, dy);
        this.setFxSprite(
          fx,
          alpha * (strong ? 0.92 : 0.82),
          pA.x,
          pA.y,
          len + 0.8,
          strong ? FX_RAIL_THICKNESS + 2 : FX_RAIL_THICKNESS,
          (Math.atan2(dy, dx) * 180) / Math.PI,
          railFrame,
        );
      }
    }
    this.hideFxPool(this.fxRailSprites, railIdx);
    const cometFrame = strong ? this.fxCometPurpleFrame : this.fxCometCyanFrame;
    const segments = strong ? 2 : 1;
    const speed = strong ? 0.92 : 0.52;
    const tail = strong ? 0.24 : 0.32;
    const topLimit = FX_CURTAIN_HALF_H - 4;
    let cometIdx = 0;
    for (const side of sides) {
      for (let s = 0; s < segments; s += 1) {
        const offset = s / segments + (side === 'left' ? 0 : 0.16);
        const raw = (this.fxTime * speed + offset) % 1;
        const headT = raw * (1 + tail) - tail;
        if (headT < 0 || headT > 1) {
          continue;
        }
        if (cometIdx >= this.fxCometSprites.length) {
          break;
        }
        const fx = this.fxCometSprites[cometIdx];
        cometIdx += 1;
        const head = this.fxRailPoint(col, side, headT);
        const tailPx = Math.min(tail * 430, Math.max(8, topLimit - head.y));
        const back = this.fxRailPoint(col, side, Math.max(0, headT - 0.05));
        let ux = back.x - head.x;
        let uy = back.y - head.y;
        if (Math.hypot(ux, uy) < 0.001) {
          ux = 0;
          uy = 1;
        }
        const deg = (Math.atan2(-ux, uy) * 180) / Math.PI;
        this.setFxSprite(fx, alpha, head.x, head.y, FX_COMET_WIDTH, tailPx, deg, cometFrame);
      }
    }
    this.hideFxPool(this.fxCometSprites, cometIdx);
  }

  private updateFxPorts(alpha: number, col: number): void {
    const xs = col >= 0 ? this.fxColumnCenter(col) : 0;
    const ys = [FX_PORT_Y, -FX_PORT_Y];
    for (let i = 0; i < this.fxPortSprites.length; i += 1) {
      const fx = this.fxPortSprites[i];
      if (col < 0 || alpha <= 0) {
        fx.node.active = false;
        continue;
      }
      this.setFxSprite(fx, alpha, xs, ys[i] ?? 0, FX_PORT_WIDTH, FX_PORT_HEIGHT, 0, this.fxPortFrame);
    }
  }

  private updateFxParticles(alpha: number, col: number, strong: boolean): void {
    if (col < 0 || alpha <= 0) {
      this.hideFxPool(this.fxParticleSprites, 0);
      return;
    }
    const cx = this.fxColumnCenter(col);
    const halfH = FX_CURTAIN_HALF_H - 10;
    const height = halfH * 2;
    const count = Math.min(this.fxParticleSeeds.length, this.fxParticleSprites.length, FX_PARTICLE_COUNT);
    for (let i = 0; i < count; i += 1) {
      const p = this.fxParticleSeeds[i];
      const speedMul = strong ? 1.35 : 1;
      const raw = (p.yFrac * height + this.fxTime * p.speed * speedMul) % height;
      const y = -halfH + raw;
      const x =
        cx + p.xFrac * (FX_CHANNEL_HALF_W - 16) + Math.sin(this.fxTime * p.swaySpeed + p.phase) * p.sway;
      if (Math.abs(x - cx) > FX_CHANNEL_HALF_W - 5) {
        this.fxParticleSprites[i].node.active = false;
        continue;
      }
      const twinkle = 0.55 + 0.45 * Math.sin(this.fxTime * (1.6 + p.swaySpeed) + p.phase * 1.7);
      const frame = strong && p.purple ? this.fxParticlePurpleFrame : this.fxParticleCyanFrame;
      const size = 10 + p.size * 5;
      this.setFxSprite(
        this.fxParticleSprites[i],
        Math.min(1, alpha * twinkle),
        x,
        y,
        size,
        size,
        0,
        frame,
      );
    }
    this.hideFxPool(this.fxParticleSprites, count);
  }

  private updateFxFlash(flashAlpha: number, flashCol: number): void {
    const fx = this.fxWarmFlashSprite;
    if (!fx) {
      return;
    }
    if (flashCol < 0 || flashAlpha <= 0) {
      fx.node.active = false;
      return;
    }
    this.setFxSprite(
      fx,
      Math.pow(flashAlpha, 1.15),
      this.fxColumnCenter(flashCol),
      0,
      FX_CHANNEL_HALF_W * 2,
      FX_CURTAIN_HALF_H * 2,
      0,
      this.fxWarmFlashFrame,
    );
  }

  getSymbolView(col: number, row: number): SymbolView | null {
    if (!this.built || col < 0 || col >= BOARD_COLUMNS || row < 0 || row >= BOARD_ROWS) {
      return null;
    }
    return this.rowViews[col]?.[row] ?? null;
  }

  /**
   * 中獎呈現（無框）：cells 內的符號保持原亮度並輕微放大脈動，
   * 其餘可見符號明顯壓暗；cells 為空時全部還原。
   */
  presentWinningCells(cells: readonly (readonly [number, number])[]): void {
    if (!this.built) {
      return;
    }
    const keys = new Set<string>();
    for (const [col, row] of cells) {
      keys.add(`${col},${row}`);
    }
    if (keys.size === 0) {
      this.clearHighlights();
      return;
    }
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const on = keys.has(`${col},${row}`);
        const view = this.rowViews[col]?.[row] ?? null;
        if (!view) {
          continue;
        }
        view.setHighlight(on);
        view.setDimmed(!on);
        view.setRewardElevated(false);
      }
    }
  }

  /**
   * 免費遊戲報獎：依實際命中 SCATTER 高亮脈動（≤1.08）並提升排序到暗角之上、星軌之下；
   * 其餘符號壓暗。cards 由 Slot53App 依後端 grid 命中格傳入。
   */
  presentFreeGameScatters(cells: readonly (readonly [number, number])[]): void {
    if (!this.built) {
      return;
    }
    const keys = new Set<string>();
    for (const [col, row] of cells) {
      keys.add(`${col},${row}`);
    }
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      for (let row = 0; row < BOARD_ROWS; row += 1) {
        const view = this.rowViews[col]?.[row] ?? null;
        if (!view) {
          continue;
        }
        const on = keys.has(`${col},${row}`);
        view.setDimmed(!on);
        view.setHighlight(on);
        view.setRewardElevated(on);
      }
    }
  }

  clearHighlights(): void {
    for (const column of this.columns) {
      for (const view of column.symbols) {
        view.setHighlight(false);
        view.setDimmed(false);
        view.setRewardElevated(false);
      }
    }
  }

  update(dt: number): void {
    if (!this.built) {
      return;
    }
    const pitch = REEL_PITCH;
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const c = this.columns[col];
      if (c.stop) {
        const st = c.stop;
        st.elapsed += dt * 1000;
        const p = Math.min(1, st.elapsed / st.duration);
        const eased = st.anticipation ? anticipationStopEase(p, st.turbo) : easeOutBack(p, 0.8);
        c.strip.scroll = st.from + (st.to - st.from) * eased;
        this.updatePositions(c);
        if (p >= 1) {
          this.finishStop(col);
        }
      } else if (c.spinning) {
        const recycled = advanceStrip(c.strip, this.spinSpeed * dt, pitch, STRIP_LENGTH, OFFSCREEN_LIMIT);
        for (const i of recycled) {
          this.setSymbolAt(c.symbols[i], this.randomCell(), this.currentBet);
          this.refreshAnticipationView(col, c.symbols[i]);
        }
        this.updatePositions(c);
      } else if (c.startDelay > 0) {
        c.startDelay = Math.max(0, c.startDelay - dt * 1000);
        if (c.startDelay === 0) {
          c.spinning = true;
        }
      }
    }
    this.updateAnticipationFx(dt);
  }

  private updatePositions(c: ColumnState): void {
    const pitch = REEL_PITCH;
    for (let i = 0; i < STRIP_LENGTH; i += 1) {
      const y = (1 - c.strip.indices[i]) * pitch - c.strip.scroll;
      c.symbols[i].node.setPosition(0, y, 0);
    }
  }

  private finishStop(col: number): void {
    const c = this.columns[col];
    const st = c.stop;
    if (!st) {
      return;
    }
    c.strip.scroll = st.to;
    for (let i = 0; i < STRIP_LENGTH; i += 1) {
      const row = st.finalRows[i];
      if (row >= 0) {
        const cell = st.finalCells[row] ?? this.randomCell();
        c.symbols[i].node.active = true;
        c.symbols[i].node.setPosition(0, (1 - row) * REEL_PITCH, 0);
        this.setSymbolAt(c.symbols[i], cell, st.bet);
        this.rowViews[col][row] = c.symbols[i];
      } else {
        c.symbols[i].node.active = false;
      }
    }
    c.spinning = false;
    c.stop = null;
    for (const view of c.symbols) {
      this.refreshAnticipationView(col, view);
    }
    this.columnStopCallback?.(col, st.finalCells);
    st.resolve();
  }

  private snapColumn(col: number, cells: Cell[], bet: number): void {
    const c = this.columns[col];
    if (!c) {
      return;
    }
    if (c.stop) {
      c.stop.resolve();
      c.stop = null;
    }
    c.spinning = false;
    c.startDelay = 0;
    // 急停落位前先清掉所有殘留 tween／縮放／壓暗，避免落位後被舊動畫拉走
    for (const view of c.symbols) {
      view.clearTransientState();
    }
    const plan = quickStopPlan(STRIP_LENGTH, BOARD_ROWS);
    c.strip = { indices: [...plan.indices], scroll: plan.targetScroll };
    for (let i = 0; i < STRIP_LENGTH; i += 1) {
      const row = plan.finalRows[i];
      if (row >= 0) {
        const cell = cells[row] ?? this.randomCell();
        c.symbols[i].node.active = true;
        c.symbols[i].node.setPosition(0, (1 - row) * REEL_PITCH, 0);
        this.setSymbolAt(c.symbols[i], cell, bet);
        this.rowViews[col][row] = c.symbols[i];
      } else {
        c.symbols[i].node.active = false;
        c.symbols[i].node.setPosition(0, (1 - i) * REEL_PITCH, 0);
      }
      this.refreshAnticipationView(col, c.symbols[i]);
    }
  }

  private setSymbolAt(view: SymbolView, cell: Cell, bet: number): void {
    const frame = this.symbolLibrary ? this.symbolLibrary.getFrame(cell.symbol) : null;
    view.setSymbol(cell, frame, bet);
  }

  private randomCell(): Cell {
    // 轉動中的隨機符號只是裝飾：MONEY 不帶金額倍數，避免滾動時顯示假金額
    const symbol = SYMBOL_IDS[Math.floor(Math.random() * SYMBOL_IDS.length)];
    return { symbol };
  }
}

function easeOutBack(t: number, s: number): number {
  const p = t - 1;
  return 1 + (s + 1) * p * p * p + s * p * p;
}

function fxSpriteColor(alpha: number): Color {
  const a = Math.max(0, Math.min(1, alpha));
  return new Color(255, 255, 255, Math.round(255 * a));
}

function createFxParticleSeeds(): FxParticleSeed[] {
  let state = 0x2f6e2b1;
  const rand = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const out: FxParticleSeed[] = [];
  for (let i = 0; i < FX_PARTICLE_COUNT; i += 1) {
    out.push({
      xFrac: (rand() * 2 - 1) * 0.78,
      yFrac: rand(),
      speed: 18 + rand() * 46,
      sway: 5 + rand() * 9,
      swaySpeed: 0.5 + rand() * 0.8,
      phase: rand() * Math.PI * 2,
      size: 1.1 + rand() * 1.5,
      purple: i % 3 === 1,
    });
  }
  return out;
}
