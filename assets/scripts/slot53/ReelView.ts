// 轉輪區：每欄一條符號帶（Symbol prefab 物件池），向下滾動、依序停輪、小幅回彈
// Mask 只裁切轉動中的輪帶；高亮框與期待框放在 Mask 外的 Effects 特效層
import {
  _decorator,
  Color,
  Component,
  Graphics,
  instantiate,
  Label,
  Layers,
  Mask,
  Node,
  Prefab,
  Sorting2D,
  Sprite,
  SpriteFrame,
  TTFFont,
  tween,
  UIOpacity,
  UITransform,
} from 'cc';
import type { Tween } from 'cc';
import type { Cell } from '../server/types';
import { BOARD_COLUMNS, BOARD_ROWS, DEFAULT_BET, SYMBOL_IDS } from '../common/slot53Config';
import { advanceStrip, createStripState, planSpinStart, planStop, quickStopPlan } from '../common/reelStrip';
import type { StripState } from '../common/reelStrip';
import { SPEED_PROFILES } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';
import { SymbolLibrary } from './SymbolLibrary';
import { SymbolView } from './SymbolView';

const { ccclass, property } = _decorator;

export const REEL_CELL_SIZE = 150;
export const REEL_CELL_GAP = 8;
export const REEL_PITCH = REEL_CELL_SIZE + REEL_CELL_GAP;
// 期待框內縮在單欄範圍內（寬 142 < 150、高 450 < 466），不與鄰欄重疊
const ANTICIPATION_INSET_X = 4;
const ANTICIPATION_INSET_Y = 8;
const ANTICIPATION_MIN_OPACITY = 140;
const ANTICIPATION_BADGE_TEXT = 'SCATTER 期待';
const STRIP_LENGTH = 8; // 3 可見列 + 上下緩衝，物件池重用
const OFFSCREEN_LIMIT = reelGridHeight() / 2 + REEL_CELL_SIZE / 2; // 308：格子中心超出即完全在可視區外
const STOP_EXTRA_TURNS = 4; // 正常停輪前至少再轉 4 格，確保最終符號在可視區上方（delta > 3*pitch）
const QUICK_STOP_EXTRA_TURNS = 2; // 急停短程收輪：delta 約 1～2 格，保留可見收尾但不拖長
const QUICK_STOP_BOUNCE = 0.9; // 急停小幅回彈（easeOutBack overshoot）

interface QuickStopPending {
  delayMs: number;
  durationMs: number;
  cells: Cell[];
  bet: number;
  resolve: () => void;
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
  /** 急停收尾：使用較小幅度回彈與短時長 */
  quick: boolean;
}

interface ColumnState {
  container: Node;
  symbols: SymbolView[];
  strip: StripState;
  spinning: boolean;
  /** 起轉錯開延遲（毫秒）；倒數到 0 才真正開始滾動 */
  startDelay: number;
  stop: StopAnim | null;
  /** 急停逐欄錯開等待（期間維持轉動），倒數到 0 才開始短程收輪 */
  quickPending: QuickStopPending | null;
}

@ccclass('ReelView')
export class ReelView extends Component {
  @property(Prefab) symbolPrefab: Prefab | null = null;
  @property(Node) columnsRoot: Node | null = null;
  @property(SymbolLibrary) symbolLibrary: SymbolLibrary | null = null;
  @property(SpriteFrame) anticipationFrame: SpriteFrame | null = null;
  @property(TTFFont) boldFont: TTFFont | null = null;

  private columns: ColumnState[] = [];
  private rowViews: SymbolView[][] = [];
  private anticipationFrames: Node[] = [];
  private anticipationOpacities: UIOpacity[] = [];
  private anticipationTweens: (Tween<UIOpacity> | null)[] = [];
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

    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const container = new Node(`Column_${col}`);
      container.layer = Layers.Enum.UI_2D;
      const ui = container.addComponent(UITransform);
      ui.setContentSize(REEL_CELL_SIZE, reelGridHeight());
      ui.setAnchorPoint(0.5, 0.5);
      container.setPosition((col - (BOARD_COLUMNS - 1) / 2) * pitch, 0, 0);
      root.addChild(container);
      const mask = container.addComponent(Mask);
      mask.type = Mask.Type.GRAPHICS_RECT;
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
        quickPending: null,
      });
      nextRowViews.push([symbols[0], symbols[1], symbols[2]]);
    }

    // 特效層：不在任何 Mask 之下，期待框完整顯示（中獎改符號脈動＋壓暗，不建立矩形高亮框）
    const effects = new Node('Effects');
    effects.layer = Layers.Enum.UI_2D;
    const effectsUi = effects.addComponent(UITransform);
    effectsUi.setContentSize(reelGridWidth(), reelGridHeight());
    effectsUi.setAnchorPoint(0.5, 0.5);
    effects.setPosition(0, 0, 0);
    root.addChild(effects);

    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const frame = new Node(`Anticipation_${col}`);
      frame.layer = Layers.Enum.UI_2D;
      const ui = frame.addComponent(UITransform);
      ui.setAnchorPoint(0.5, 0.5);
      frame.setPosition((col - (BOARD_COLUMNS - 1) / 2) * pitch, 0, 0);
      const sprite = frame.addComponent(Sprite);
      // 必須先設 CUSTOM 再指派 spriteFrame：預設 TRIMMED 會在指派當下把 UITransform 改成 trim 後尺寸
      sprite.type = Sprite.Type.SLICED;
      sprite.sizeMode = Sprite.SizeMode.CUSTOM;
      sprite.spriteFrame = this.anticipationFrame;
      // 期待框 PNG 本身已是金色細框（透明中心），白色乘色維持原色
      sprite.color = new Color(255, 255, 255, 255);
      ui.setContentSize(REEL_CELL_SIZE - ANTICIPATION_INSET_X * 2, reelGridHeight() - ANTICIPATION_INSET_Y * 2);
      const opacity = frame.addComponent(UIOpacity);
      opacity.opacity = 255;
      const sorting = frame.addComponent(Sorting2D);
      sorting.sortingLayer = 0;
      sorting.sortingOrder = 270;
      frame.active = false;
      frame.addChild(this.createAnticipationBadge());
      effects.addChild(frame);
      this.anticipationFrames.push(frame);
      this.anticipationOpacities.push(opacity);
      this.anticipationTweens.push(null);
    }

    this.columns = nextColumns;
    this.rowViews = nextRowViews;
    this.built = true;
    return true;
  }

  onDestroy(): void {
    // 避免 await 中的停輪 Promise 永遠不 settle
    for (const c of this.columns) {
      if (c.stop) {
        const st = c.stop;
        c.stop = null;
        st.resolve();
      }
      if (c.quickPending) {
        const q = c.quickPending;
        c.quickPending = null;
        q.resolve();
      }
      c.spinning = false;
      c.startDelay = 0;
    }
    for (const tw of this.anticipationTweens) {
      tw?.stop();
    }
    this.anticipationTweens = [];
    this.anticipationOpacities = [];
    this.built = false;
  }

  /** 設定盤面（grid[欄][列]）；圖示向 SymbolLibrary 取；bet 用於 MONEY 顯示金額 */
  setGrid(grid: Cell[][], bet: number = DEFAULT_BET): void {
    if (!this.ensureBuilt()) {
      return;
    }
    this.clearHighlights();
    this.setAnticipation([], false);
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
    this.setAnticipation([], false);
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const c = this.columns[col];
      if (c.stop) {
        c.stop.resolve();
        c.stop = null;
      }
      if (c.quickPending) {
        c.quickPending.resolve();
        c.quickPending = null;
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
  stopColumn(col: number, cells: Cell[], bet: number, durationMs: number): Promise<void> {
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
        quick: false,
      };
    });
  }

  /**
   * 急停（sample-like）：保留最終盤面正確性，但以短時收尾動畫取代瞬移。
   * - 已停妥欄位不動；正常停輪中的欄位沿用既有 plan 縮短收尾；
   * - 尚未停輪欄位走短程 planStop（1～2 格）並帶小幅回彈；
   * - staggerMs > 0 時逐欄錯開（期間維持轉動）；快／急速傳 0 同時收。
   */
  skipToResult(grid: Cell[][], bet: number = DEFAULT_BET, durationMs = 120, staggerMs = 0): Promise<void> {
    if (!this.ensureBuilt()) {
      return Promise.resolve();
    }
    this.setAnticipation([], false);
    const duration = Math.max(1, durationMs);
    const jobs: Promise<void>[] = [];
    let wave = 0;
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const c = this.columns[col];
      if (!c) {
        continue;
      }
      if (c.stop) {
        // 已在正常停輪中：沿用已排好的最終盤面，只縮短收尾動畫
        const st = c.stop;
        const previousResolve = st.resolve;
        jobs.push(
          new Promise<void>((resolve) => {
            st.resolve = () => {
              previousResolve();
              resolve();
            };
          }),
        );
        st.from = c.strip.scroll;
        st.elapsed = 0;
        st.duration = duration;
        st.quick = true;
        continue;
      }
      if (!c.spinning && !c.quickPending && c.startDelay <= 0) {
        // 已停妥（正常停輪 finishStop 已是 grid）
        continue;
      }
      const delayMs = wave * Math.max(0, staggerMs);
      wave += 1;
      c.startDelay = 0;
      if (c.quickPending) {
        c.quickPending.resolve();
        c.quickPending = null;
      }
      if (delayMs <= 0) {
        jobs.push(
          new Promise<void>((resolve) => {
            this.beginQuickStop(col, grid[col] ?? [], bet, duration, resolve);
          }),
        );
      } else {
        jobs.push(
          new Promise<void>((resolve) => {
            c.quickPending = {
              delayMs,
              durationMs: duration,
              cells: grid[col] ?? [],
              bet,
              resolve,
            };
          }),
        );
      }
    }
    return Promise.all(jobs).then(() => undefined);
  }

  /** 急停單欄：以短程 planStop 排入最終盤面並建立短時收尾動畫 */
  private beginQuickStop(col: number, cells: Cell[], bet: number, durationMs: number, resolve: () => void): void {
    const c = this.columns[col];
    if (!c) {
      resolve();
      return;
    }
    const pitch = REEL_PITCH;
    const plan = planStop(c.strip, pitch, STRIP_LENGTH, QUICK_STOP_EXTRA_TURNS, OFFSCREEN_LIMIT, BOARD_ROWS);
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
    }
    c.spinning = false;
    c.startDelay = 0;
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
      quick: true,
    };
  }

  /** 期待徽章：透明金框內上方一個小藥丸（SCATTER 圖示＋「SCATTER 期待」），跟框同步脈動 */
  private createAnticipationBadge(): Node {
    const badge = new Node('AnticipationBadge');
    badge.layer = Layers.Enum.UI_2D;
    const ui = badge.addComponent(UITransform);
    ui.setContentSize(130, 26);
    ui.setAnchorPoint(0.5, 0.5);
    badge.setPosition(0, 208, 0);
    badge.addChild(this.createBadgeBackground());
    badge.addChild(this.createBadgeIcon());
    badge.addChild(this.createBadgeLabel());
    return badge;
  }

  private createBadgeBackground(): Node {
    const node = new Node('BadgeBg');
    node.layer = Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setContentSize(130, 26);
    ui.setAnchorPoint(0.5, 0.5);
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = new Color(16, 22, 46, 235);
    graphics.strokeColor = new Color(51, 64, 110, 255);
    graphics.lineWidth = 2;
    graphics.roundRect(-65, -13, 130, 26, 8);
    graphics.fill();
    graphics.stroke();
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = 272;
    return node;
  }

  private createBadgeIcon(): Node {
    const node = new Node('BadgeIcon');
    node.layer = Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setContentSize(18, 18);
    ui.setAnchorPoint(0.5, 0.5);
    node.setPosition(-50, 0, 0);
    const sprite = node.addComponent(Sprite);
    sprite.type = Sprite.Type.SIMPLE;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = this.symbolLibrary?.getFrame('SCATTER') ?? null;
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = 273;
    return node;
  }

  private createBadgeLabel(): Node {
    const node = new Node('BadgeLabel');
    node.layer = Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setContentSize(96 * 2, 20 * 2);
    ui.setAnchorPoint(0.5, 0.5);
    node.setPosition(11, 0, 0);
    node.setScale(0.5, 0.5, 1);
    const label = node.addComponent(Label);
    label.string = ANTICIPATION_BADGE_TEXT;
    label.fontSize = 13 * 2;
    label.lineHeight = 16 * 2;
    label.color = new Color(222, 185, 105, 255);
    label.horizontalAlign = Label.HorizontalAlign.LEFT;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.SHRINK;
    label.enableWrapText = false;
    label.cacheMode = Label.CacheMode.CHAR;
    label.isBold = false;
    if (this.boldFont) {
      label.font = this.boldFont;
    }
    label.enableOutline = true;
    label.outlineColor = new Color(5, 8, 24, 255);
    label.outlineWidth = 4;
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = 274;
    return node;
  }

  /** Scatter 期待演出：指定欄顯示透明金框＋SCATTER 期待徽章（特效層，不在 Mask 下） */
  setAnticipation(cols: number[], on: boolean): void {
    for (let col = 0; col < BOARD_COLUMNS; col += 1) {
      const frame = this.anticipationFrames[col];
      if (!frame) {
        continue;
      }
      const show = on && cols.includes(col);
      const opacity = this.anticipationOpacities[col] ?? null;
      if (show) {
        frame.active = true;
        if (opacity) {
          opacity.opacity = 255;
        }
        if (!this.anticipationTweens[col] && opacity) {
          // 以透明度脈動取代縮放：框固定內縮在該欄範圍內，不會吃到鄰欄
          this.anticipationTweens[col] = tween(opacity)
            .repeatForever(
              tween()
                .to(0.45, { opacity: ANTICIPATION_MIN_OPACITY })
                .to(0.45, { opacity: 255 }),
            )
            .start();
        }
      } else {
        frame.active = false;
        this.anticipationTweens[col]?.stop();
        this.anticipationTweens[col] = null;
        if (opacity) {
          opacity.opacity = 255;
        }
      }
    }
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
      }
    }
  }

  clearHighlights(): void {
    for (const column of this.columns) {
      for (const view of column.symbols) {
        view.setHighlight(false);
        view.setDimmed(false);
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
        c.strip.scroll = st.from + (st.to - st.from) * easeOutBack(p, st.quick ? QUICK_STOP_BOUNCE : 0.8);
        this.updatePositions(c);
        if (p >= 1) {
          this.finishStop(col);
        }
      } else if (c.quickPending) {
        const q = c.quickPending;
        q.delayMs = Math.max(0, q.delayMs - dt * 1000);
        if (q.delayMs <= 0) {
          c.quickPending = null;
          this.beginQuickStop(col, q.cells, q.bet, q.durationMs, q.resolve);
        } else if (c.spinning) {
          // 急停逐欄錯開期間尚未收的欄位照常轉動
          const recycled = advanceStrip(c.strip, this.spinSpeed * dt, pitch, STRIP_LENGTH, OFFSCREEN_LIMIT);
          for (const i of recycled) {
            this.setSymbolAt(c.symbols[i], this.randomCell(), this.currentBet);
          }
          this.updatePositions(c);
        }
      } else if (c.spinning) {
        const recycled = advanceStrip(c.strip, this.spinSpeed * dt, pitch, STRIP_LENGTH, OFFSCREEN_LIMIT);
        for (const i of recycled) {
          this.setSymbolAt(c.symbols[i], this.randomCell(), this.currentBet);
        }
        this.updatePositions(c);
      } else if (c.startDelay > 0) {
        c.startDelay = Math.max(0, c.startDelay - dt * 1000);
        if (c.startDelay === 0) {
          c.spinning = true;
        }
      }
    }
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
    if (c.quickPending) {
      c.quickPending.resolve();
      c.quickPending = null;
    }
    c.spinning = false;
    c.startDelay = 0;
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
