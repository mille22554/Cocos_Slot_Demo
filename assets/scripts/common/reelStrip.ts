// 轉輪符號帶的停輪位置映射（純邏輯，不依賴 Cocos；ReelView 與測試共用）
export interface StripState {
  indices: number[];
  scroll: number;
}

export interface StopPlan {
  targetScroll: number;
  indices: number[];
  // 每個 SymbolView 對應的最終列（0 上、1 中、2 下；-1 表示停輪後不可見）
  finalRows: number[];
  // 可見列 0..visibleCount-1 對應的 SymbolView 索引
  visibleRows: number[];
}

export function createStripState(stripLength: number): StripState {
  return {
    indices: Array.from({ length: stripLength }, (_, i) => i),
    scroll: 0,
  };
}

/** 轉動推進：更新 scroll，將落到可視區下方的符號回收至上方；回傳被回收的 SymbolView 索引 */
export function advanceStrip(
  state: StripState,
  deltaScroll: number,
  pitch: number,
  stripLength: number,
  offscreenLimit: number,
): number[] {
  state.scroll += deltaScroll;
  const recycled: number[] = [];
  for (let i = 0; i < stripLength; i += 1) {
    let y = (1 - state.indices[i]) * pitch - state.scroll;
    let didRecycle = false;
    while (y < -offscreenLimit) {
      state.indices[i] -= stripLength;
      y += stripLength * pitch;
      didRecycle = true;
    }
    if (didRecycle) {
      recycled.push(i);
    }
  }
  return recycled;
}

/**
 * 規劃停輪：挑選目前完全在可視區外的 SymbolView 當最終可見列，
 * 把它們的索引排到停輪後剛好落在列 0..visibleCount-1 的位置。
 * 呼叫端在停輪開始時把 grid 該列符號寫入這些 SymbolView，停輪結束即可見且不再替換。
 */
export function planStop(
  state: StripState,
  pitch: number,
  stripLength: number,
  extraTurns: number,
  offscreenLimit: number,
  visibleCount: number,
): StopPlan {
  const m = Math.floor(state.scroll / pitch) + extraTurns;
  const targetScroll = m * pitch;
  const indices = [...state.indices];
  const finalRows = new Array<number>(stripLength).fill(-1);
  const offscreen: { index: number; score: number }[] = [];
  for (let i = 0; i < stripLength; i += 1) {
    const y = (1 - indices[i]) * pitch - state.scroll;
    if (y >= offscreenLimit || y <= -offscreenLimit) {
      offscreen.push({ index: i, score: Math.abs(y) });
    }
  }
  offscreen.sort((a, b) => b.score - a.score || a.index - b.index);
  if (offscreen.length < visibleCount) {
    const chosen = new Set(offscreen.map((item) => item.index));
    const rest: { index: number; score: number }[] = [];
    for (let i = 0; i < stripLength; i += 1) {
      if (!chosen.has(i)) {
        const y = (1 - indices[i]) * pitch - state.scroll;
        rest.push({ index: i, score: Math.abs(y) });
      }
    }
    rest.sort((a, b) => b.score - a.score || a.index - b.index);
    offscreen.push(...rest);
  }
  const visibleRows: number[] = [];
  const chosenIndices = new Set<number>();
  for (let row = 0; row < visibleCount; row += 1) {
    const symbolIndex = offscreen[row].index;
    finalRows[symbolIndex] = row;
    indices[symbolIndex] = row - m;
    chosenIndices.add(row - m);
    visibleRows[row] = symbolIndex;
  }
  // 非最終符號若與最終符號的新索引整數相同，往另一份週期移開（兩者都在可視區外，不會看到跳動）
  for (let i = 0; i < stripLength; i += 1) {
    if (finalRows[i] >= 0) {
      continue;
    }
    while (chosenIndices.has(indices[i])) {
      indices[i] -= stripLength;
    }
  }
  return { targetScroll, indices, finalRows, visibleRows };
}

/**
 * 依權威盤面決定 Scatter 期待從哪一欄停妥後開始：
 * 已停欄位累計 2 個指定符號、全盤總數達 minTotal 以上，且後面還有欄位時，
 * 回傳觸發的欄索引（該欄停妥後，後續欄位亮期待框並延長轉動）；否則 -1。
 */
export function findAnticipationTriggerCol(
  grid: readonly (readonly { symbol: string }[])[],
  symbol: string,
  minTotal = 3,
): number {
  let total = 0;
  for (const column of grid) {
    for (const cell of column) {
      if (cell.symbol === symbol) {
        total += 1;
      }
    }
  }
  if (total < minTotal) {
    return -1;
  }
  let seen = 0;
  for (let col = 0; col < grid.length; col += 1) {
    for (const cell of grid[col]) {
      if (cell.symbol === symbol) {
        seen += 1;
      }
    }
    if (seen >= 2) {
      return col < grid.length - 1 ? col : -1;
    }
  }
  return -1;
}

export interface SpinStartPlan {
  strip: StripState;
  /** 新 slot 索引 → 舊 SymbolView 索引（前 visibleCount 個是原本可見列） */
  viewOrder: number[];
}

/**
 * 起轉正規化：把目前可見列的 SymbolView（visibleSlots，依列 0..N-1）搬到新輪帶索引 0..N-1、
 * scroll = 0，其餘 SymbolView 依原順序補在後面當緩衝；可見列內容不換。
 */
export function planSpinStart(visibleSlots: readonly number[], stripLength: number): SpinStartPlan {
  const viewOrder: number[] = [];
  const used = new Set<number>();
  for (const slot of visibleSlots) {
    if (Number.isInteger(slot) && slot >= 0 && slot < stripLength && !used.has(slot)) {
      viewOrder.push(slot);
      used.add(slot);
    }
  }
  for (let i = 0; i < stripLength; i += 1) {
    if (!used.has(i)) {
      viewOrder.push(i);
    }
  }
  return { strip: createStripState(stripLength), viewOrder };
}

/** 快速停輪：直接把 SymbolView 0..visibleCount-1 排到可見列，不做動畫 */
export function quickStopPlan(stripLength: number, visibleCount: number): StopPlan {
  const indices = Array.from({ length: stripLength }, (_, i) => i);
  const finalRows = new Array<number>(stripLength).fill(-1);
  const visibleRows: number[] = [];
  for (let row = 0; row < visibleCount; row += 1) {
    finalRows[row] = row;
    visibleRows[row] = row;
  }
  return { targetScroll: 0, indices, finalRows, visibleRows };
}

/** 依索引與 scroll 計算目前可見列上的符號（測試用；停輪後應等於 grid 該欄） */
export function visibleCellsAtScroll<T>(
  indices: number[],
  scroll: number,
  pitch: number,
  visibleCount: number,
  cellBySymbolIndex: readonly (T | null)[],
): (T | null)[] {
  const out: (T | null)[] = new Array<T | null>(visibleCount).fill(null);
  for (let i = 0; i < indices.length; i += 1) {
    const y = (1 - indices[i]) * pitch - scroll;
    for (let row = 0; row < visibleCount; row += 1) {
      if (Math.abs(y - (1 - row) * pitch) < 1e-6) {
        out[row] = cellBySymbolIndex[i] ?? null;
      }
    }
  }
  return out;
}
