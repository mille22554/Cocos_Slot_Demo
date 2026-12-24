// SCATTER 期待演出純邏輯控制器（不依賴 Cocos；Slot53App 與測試共用）
// 規則：任一欄停妥後，已停欄位累計 SCATTER === 2 且仍有未停欄位才進入期待；
// 單欄聚焦 → 落空熄框進入空檔（聚光燈/脈動維持）→ 接棒下一欄；
// 集滿 3 顆、最終落空、急停三種收尾各自結束期待狀態。
export interface AnticipationCellLike {
  symbol: string;
}

export type AnticipationPhase = 'idle' | 'focus' | 'gap' | 'complete' | 'miss' | 'cancelled';

export interface AnticipationViewState {
  phase: AnticipationPhase;
  active: boolean;
  /** 目前聚焦欄；-1 表示無聚焦（空檔或收尾） */
  focusCol: number;
  /** 期待框所在欄；空檔時為 -1（只熄框，不影響聚光燈） */
  frameCol: number;
  /** 聚光燈：除當前期待欄外壓暗非 SCATTER，已停 SCATTER 脈動 */
  spotlight: boolean;
  /** 已停 SCATTER 高亮脈動 */
  pulse: boolean;
  /** 最後一個未停欄位：壓暗與脈動加強一階 */
  strong: boolean;
  /** 已停欄位累計 SCATTER 數 */
  scatterCount: number;
  settled: boolean[];
}

export type AnticipationTransition =
  | { type: 'idle' }
  | { type: 'noop' }
  | { type: 'focus'; col: number }
  | { type: 'gap'; gapMs: number; col: number }
  | { type: 'complete'; col: number }
  | { type: 'final-miss' }
  | { type: 'quick-stop' };

export class AnticipationController {
  private readonly totalColumns: number;
  private readonly scatterSymbol: string;
  private settled: boolean[];
  private scatterCount = 0;
  private phase: AnticipationPhase = 'idle';
  private focusCol = -1;

  constructor(totalColumns: number, scatterSymbol = 'SCATTER') {
    this.totalColumns = totalColumns;
    this.scatterSymbol = scatterSymbol;
    this.settled = new Array<boolean>(totalColumns).fill(false);
  }

  reset(): void {
    this.settled = new Array<boolean>(this.totalColumns).fill(false);
    this.scatterCount = 0;
    this.phase = 'idle';
    this.focusCol = -1;
  }

  getPhase(): AnticipationPhase {
    return this.phase;
  }

  isActive(): boolean {
    return this.phase === 'focus' || this.phase === 'gap';
  }

  getScatterCount(): number {
    return this.scatterCount;
  }

  getViewState(): AnticipationViewState {
    const active = this.isActive();
    const unsettled: number[] = [];
    for (let col = 0; col < this.totalColumns; col += 1) {
      if (!this.settled[col]) {
        unsettled.push(col);
      }
    }
    const focusCol = this.phase === 'focus' ? this.focusCol : -1;
    return {
      phase: this.phase,
      active,
      focusCol,
      frameCol: focusCol,
      spotlight: active,
      pulse: active,
      strong: active && unsettled.length === 1,
      scatterCount: this.scatterCount,
      settled: [...this.settled],
    };
  }

  /** 任一欄停妥：回傳期待狀態轉移（事件為冪等，同一欄重複呼叫不重複計數） */
  onColumnSettled(col: number, cells: readonly AnticipationCellLike[], gapMs = 0): AnticipationTransition {
    if (col < 0 || col >= this.totalColumns || this.settled[col]) {
      return { type: 'noop' };
    }
    this.settled[col] = true;
    for (const cell of cells) {
      if (cell.symbol === this.scatterSymbol) {
        this.scatterCount += 1;
      }
    }
    if (this.phase !== 'idle' && this.phase !== 'focus' && this.phase !== 'gap') {
      return { type: 'noop' };
    }
    if (this.phase === 'idle') {
      if (this.scatterCount === 2) {
        const next = this.findNextUnsettled();
        if (next >= 0) {
          this.phase = 'focus';
          this.focusCol = next;
          return { type: 'focus', col: next };
        }
      }
      return { type: 'idle' };
    }
    if (this.phase === 'focus') {
      if (this.scatterCount >= 3) {
        const completedCol = col;
        this.phase = 'complete';
        this.focusCol = -1;
        return { type: 'complete', col: completedCol };
      }
      if (col === this.focusCol) {
        const missedCol = this.focusCol;
        this.phase = 'gap';
        this.focusCol = -1;
        return { type: 'gap', gapMs: Math.max(0, gapMs), col: missedCol };
      }
      // 其他欄停妥但未達 3：維持目前聚焦（並行停輪時可能發生）
      return { type: 'noop' };
    }
    // phase === 'gap'
    if (this.scatterCount >= 3) {
      this.phase = 'complete';
      this.focusCol = -1;
      return { type: 'complete', col };
    }
    return { type: 'noop' };
  }

  /**
   * 空檔結束（接棒計時器到點）：二次檢查該欄仍未停且轉動中，
   * 已停妥不亮框；無任何可接棒欄位且 <3 顆時走最終欄落空收尾。
   */
  onGapElapsed(isSpinning?: (col: number) => boolean): AnticipationTransition {
    if (this.phase !== 'gap') {
      return { type: 'noop' };
    }
    if (this.scatterCount >= 3) {
      this.phase = 'complete';
      this.focusCol = -1;
      return { type: 'complete', col: -1 };
    }
    const canSpin = isSpinning ?? (() => true);
    let next = -1;
    for (let col = 0; col < this.totalColumns; col += 1) {
      if (this.settled[col]) {
        continue;
      }
      if (!canSpin(col)) {
        continue;
      }
      next = col;
      break;
    }
    if (next < 0) {
      this.phase = 'miss';
      this.focusCol = -1;
      return { type: 'final-miss' };
    }
    this.phase = 'focus';
    this.focusCol = next;
    return { type: 'focus', col: next };
  }

  /** 急停：立即結束期待狀態，清除框/壓暗/脈動（由 ReelView 同步清除），之後接棒計時器不再生效 */
  onQuickStop(): AnticipationTransition {
    this.phase = 'cancelled';
    this.focusCol = -1;
    return { type: 'quick-stop' };
  }

  private findNextUnsettled(): number {
    for (let col = 0; col < this.totalColumns; col += 1) {
      if (!this.settled[col]) {
        return col;
      }
    }
    return -1;
  }
}

/**
 * 依權威盤面找第一個會讓「已停欄位累計 SCATTER」嚴格等於 need 的欄（且後面還有欄位）。
 * 用於 Slot53App 在該欄停妥前不先啟動後續欄位，以保留單欄聚焦的期待演出；
 * 從 1 顆直接跳 3 顆（前綴累計跳過 2）不觸發，回傳 -1。
 */
export function findAnticipationTriggerCol(
  grid: readonly (readonly AnticipationCellLike[])[],
  symbol = 'SCATTER',
  need = 2,
): number {
  let seen = 0;
  for (let col = 0; col < grid.length; col += 1) {
    for (const cell of grid[col]) {
      if (cell.symbol === symbol) {
        seen += 1;
      }
    }
    if (seen === need) {
      return col < grid.length - 1 ? col : -1;
    }
    if (seen > need) {
      return -1;
    }
  }
  return -1;
}

/** 盤面指定符號總數（測試與急停後觸發判定用） */
export function gridScatterCount(grid: readonly (readonly AnticipationCellLike[])[], symbol = 'SCATTER'): number {
  let count = 0;
  for (const column of grid) {
    for (const cell of column) {
      if (cell.symbol === symbol) {
        count += 1;
      }
    }
  }
  return count;
}

/** 最終盤面是否達免費遊戲觸發門檻（急停不吞觸發流程，供邏輯測試核對） */
export function gridTriggersScatterFreeGame(
  grid: readonly (readonly AnticipationCellLike[])[],
  symbol = 'SCATTER',
  minCount = 3,
): boolean {
  return gridScatterCount(grid, symbol) >= minCount;
}

/**
 * 期待欄停輪進度曲線：前段中高速，尾段分三段逐格煞車（每段速度遞減）；
 * 急速沿用簡短單段減速。回傳 0..1 單調遞增、不越界。
 */
export function anticipationStopEase(t: number, turbo = false): number {
  const p = Math.max(0, Math.min(1, t));
  if (turbo) {
    return 1 - (1 - p) * (1 - p);
  }
  const EARLY_END = 0.55;
  const EARLY_PROGRESS = 0.72;
  if (p <= EARLY_END) {
    return (p / EARLY_END) * EARLY_PROGRESS;
  }
  const u = (p - EARLY_END) / (1 - EARLY_END);
  const splits = [0.34, 0.68, 1];
  const cumulative = [0, 0.42, 0.75, 1];
  for (let i = 0; i < splits.length; i += 1) {
    const start = i === 0 ? 0 : splits[i - 1];
    if (u <= splits[i] || i === splits.length - 1) {
      const local = Math.max(0, Math.min(1, (u - start) / (splits[i] - start)));
      const tail = cumulative[i] + (cumulative[i + 1] - cumulative[i]) * local;
      return EARLY_PROGRESS + (1 - EARLY_PROGRESS) * tail;
    }
  }
  return 1;
}
