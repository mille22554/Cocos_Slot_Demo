// 轉輪符號帶停輪位置映射測試：停輪／快速停輪後可見 3 格必須等於後端 grid 該欄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStrip,
  createStripState,
  findAnticipationTriggerCol,
  planSpinStart,
  planStop,
  quickStopPlan,
  visibleCellsAtScroll,
} from '../assets/scripts/common/reelStrip';
import type { Cell } from '../assets/scripts/server/types';

const PITCH = 158;
const STRIP_LENGTH = 8;
const VISIBLE = 3;
const OFFSCREEN_LIMIT = 308;
const EXTRA_TURNS = 4;

function makeGrid(seed: number): Cell[][] {
  const symbols = ['PLANET', 'SHIP', 'ROVER', 'DRILL', 'CRYSTAL', 'GOLD', 'SILVER', 'COPPER', 'WILD', 'SCATTER', 'MONEY'] as const;
  const grid: Cell[][] = [];
  for (let col = 0; col < 5; col += 1) {
    const column: Cell[] = [];
    for (let row = 0; row < VISIBLE; row += 1) {
      const symbol = symbols[(seed + col * 7 + row * 3) % symbols.length];
      column.push(symbol === 'MONEY' ? { symbol, moneyMultiplier: 1 + ((seed + row) % 4) } : { symbol });
    }
    grid.push(column);
  }
  return grid;
}

function assertStopPlanMatchesGrid(scroll: number, grid: Cell[][]): void {
  for (let col = 0; col < grid.length; col += 1) {
    const state = createStripState(STRIP_LENGTH);
    advanceStrip(state, scroll + col * 37, PITCH, STRIP_LENGTH, OFFSCREEN_LIMIT);
    const beforeIndices = [...state.indices];
    const beforeScroll = state.scroll;
    const plan = planStop(state, PITCH, STRIP_LENGTH, EXTRA_TURNS, OFFSCREEN_LIMIT, VISIBLE);
    const cellByIndex: (Cell | null)[] = new Array<Cell | null>(STRIP_LENGTH).fill(null);
    for (let i = 0; i < STRIP_LENGTH; i += 1) {
      const row = plan.finalRows[i];
      if (row >= 0) {
        cellByIndex[i] = grid[col][row];
        // 被選為最終列的 SymbolView 在停輪開始時必須完全在可視區外（改內容不會被看到）
        const y = (1 - beforeIndices[i]) * PITCH - beforeScroll;
        assert.ok(y >= OFFSCREEN_LIMIT || y <= -OFFSCREEN_LIMIT, `col ${col} symbol ${i} 停輪前 y=${y} 應在可視區外`);
      }
    }
    assert.ok(plan.targetScroll > beforeScroll, '停輪目標 scroll 應大於目前 scroll');
    assert.ok(plan.targetScroll - beforeScroll > 3 * PITCH - 1e-6, '停輪前至少再轉 3 格以上');
    for (let row = 0; row < VISIBLE; row += 1) {
      const symbolIndex = plan.visibleRows[row];
      assert.equal(plan.finalRows[symbolIndex], row, `可見列 ${row} 應對應 finalRows=${row}`);
    }
    const visible = visibleCellsAtScroll(plan.indices, plan.targetScroll, PITCH, VISIBLE, cellByIndex);
    assert.deepEqual(visible, grid[col], `col ${col} 停輪後可見 3 格應等於 grid`);
  }
}

test('停輪位置映射：多種 scroll 與盤面下，停輪後可見 3 格等於 grid', () => {
  const scrolls = [0, 1, 79, 157, 158, 159, 316, 500, 1120, 2399.5, 10000.25];
  for (let seed = 0; seed < 5; seed += 1) {
    const grid = makeGrid(seed);
    for (const scroll of scrolls) {
      assertStopPlanMatchesGrid(scroll, grid);
    }
  }
});

test('急停短程映射：extraTurns=2 仍能在短距離內對齊 grid', () => {
  const QUICK_EXTRA_TURNS = 2;
  for (let seed = 0; seed < 5; seed += 1) {
    const grid = makeGrid(seed);
    for (const scroll of [0, 79, 157, 158, 159, 500, 2399.5]) {
      for (let col = 0; col < grid.length; col += 1) {
        const state = createStripState(STRIP_LENGTH);
        advanceStrip(state, scroll + col * 37, PITCH, STRIP_LENGTH, OFFSCREEN_LIMIT);
        const beforeScroll = state.scroll;
        const plan = planStop(state, PITCH, STRIP_LENGTH, QUICK_EXTRA_TURNS, OFFSCREEN_LIMIT, VISIBLE);
        const delta = plan.targetScroll - beforeScroll;
        assert.ok(delta > 0, '急停目標 scroll 應大於目前 scroll');
        assert.ok(delta >= PITCH - 1e-6 && delta <= 2 * PITCH + 1e-6, `急停距離約 1～2 格（實際 ${delta}）`);
        const cellByIndex: (Cell | null)[] = new Array<Cell | null>(STRIP_LENGTH).fill(null);
        for (let i = 0; i < STRIP_LENGTH; i += 1) {
          const row = plan.finalRows[i];
          if (row >= 0) {
            cellByIndex[i] = grid[col][row];
          }
        }
        assert.deepEqual(
          visibleCellsAtScroll(plan.indices, plan.targetScroll, PITCH, VISIBLE, cellByIndex),
          grid[col],
          `col ${col} 急停後可見 3 格應等於 grid`,
        );
      }
    }
  }
});

test('快速停輪：可見 3 格直接等於 grid（不靠事後替換）', () => {
  for (let seed = 0; seed < 5; seed += 1) {
    const grid = makeGrid(seed);
    for (let col = 0; col < grid.length; col += 1) {
      const plan = quickStopPlan(STRIP_LENGTH, VISIBLE);
      const cellByIndex: (Cell | null)[] = new Array<Cell | null>(STRIP_LENGTH).fill(null);
      for (let i = 0; i < STRIP_LENGTH; i += 1) {
        const row = plan.finalRows[i];
        if (row >= 0) {
          cellByIndex[i] = grid[col][row];
        }
      }
      assert.deepEqual(plan.visibleRows, [0, 1, 2]);
      assert.deepEqual(plan.finalRows.slice(0, 3), [0, 1, 2]);
      const visible = visibleCellsAtScroll(plan.indices, plan.targetScroll, PITCH, VISIBLE, cellByIndex);
      assert.deepEqual(visible, grid[col], `col ${col} 快速停輪後可見 3 格應等於 grid`);
    }
  }
});

test('Scatter 期待：已停欄位累計 2 個且全盤 ≥3 個才觸發，且後面要還有欄位', () => {
  const empty = (): Cell[][] =>
    Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => ({ symbol: 'COPPER' }) as Cell));
  const scatterAt = (grid: Cell[][], col: number, row: number): void => {
    grid[col][row] = { symbol: 'SCATTER' };
  };

  // 第 1、2 欄各 1 個（含第 3 顆在第 3 欄）→ 第 2 欄停妥後開始期待
  const gridA = empty();
  scatterAt(gridA, 0, 0);
  scatterAt(gridA, 1, 1);
  scatterAt(gridA, 2, 2);
  assert.equal(findAnticipationTriggerCol(gridA, 'SCATTER'), 1);

  // 第 1、3、5 欄（強制觸發情境）→ 第 3 欄停妥後才開始期待
  const gridB = empty();
  scatterAt(gridB, 0, 0);
  scatterAt(gridB, 2, 1);
  scatterAt(gridB, 4, 2);
  assert.equal(findAnticipationTriggerCol(gridB, 'SCATTER'), 2);

  // 同一欄 2 顆 + 別欄 1 顆 → 該欄停妥即期待
  const gridC = empty();
  scatterAt(gridC, 0, 0);
  scatterAt(gridC, 0, 2);
  scatterAt(gridC, 3, 1);
  assert.equal(findAnticipationTriggerCol(gridC, 'SCATTER'), 0);

  // 全盤只有 2 顆 → 不會觸發免費遊戲，不期待
  const gridD = empty();
  scatterAt(gridD, 0, 0);
  scatterAt(gridD, 1, 0);
  assert.equal(findAnticipationTriggerCol(gridD, 'SCATTER'), -1);

  // 第 3 顆要等最後一欄才出現 2 顆 → 後面沒欄位，不期待
  const gridE = empty();
  scatterAt(gridE, 3, 0);
  scatterAt(gridE, 4, 0);
  scatterAt(gridE, 4, 2);
  assert.equal(findAnticipationTriggerCol(gridE, 'SCATTER'), -1);

  // 無 SCATTER
  assert.equal(findAnticipationTriggerCol(empty(), 'SCATTER'), -1);
});

test('起轉保留可見符號：正規化後 scroll=0 可見列等於原盤面，停輪落定等於新盤面', () => {
  for (let seed = 0; seed < 5; seed += 1) {
    const oldGrid = makeGrid(seed);
    const newGrid = makeGrid(seed + 11);
    for (const scroll of [0, 79, 159, 777.5, 2399.5]) {
      // 模擬上一轉停定在任意 scroll、可見列可能落在任意 SymbolView（planStop 會挑緩衝格）
      const state = createStripState(STRIP_LENGTH);
      advanceStrip(state, scroll, PITCH, STRIP_LENGTH, OFFSCREEN_LIMIT);
      const stopOld = planStop(state, PITCH, STRIP_LENGTH, EXTRA_TURNS, OFFSCREEN_LIMIT, VISIBLE);
      const visibleSlots = [0, 1, 2].map((row) => stopOld.visibleRows[row]);

      const spin = planSpinStart(visibleSlots, STRIP_LENGTH);
      // 前 3 個 slot 仍是原本可見列那幾個 SymbolView，順序照列 0..2
      assert.deepEqual(spin.viewOrder.slice(0, VISIBLE), visibleSlots);
      assert.deepEqual([...spin.viewOrder].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
      assert.equal(spin.strip.scroll, 0);
      assert.deepEqual(spin.strip.indices, [0, 1, 2, 3, 4, 5, 6, 7]);

      // 起轉瞬間（scroll=0）可見列內容不變
      const cellBySlot: (Cell | null)[] = new Array<Cell | null>(STRIP_LENGTH).fill(null);
      for (let row = 0; row < VISIBLE; row += 1) {
        cellBySlot[row] = oldGrid[0][row];
      }
      assert.deepEqual(
        visibleCellsAtScroll(spin.strip.indices, spin.strip.scroll, PITCH, VISIBLE, cellBySlot),
        oldGrid[0],
        `col 0 scroll=${scroll} 起轉瞬間可見符號應維持原盤面`,
      );

      // 起步捲動後停輪，可見 3 格仍等於後端新盤面 grid
      advanceStrip(spin.strip, 61, PITCH, STRIP_LENGTH, OFFSCREEN_LIMIT);
      const stopNew = planStop(spin.strip, PITCH, STRIP_LENGTH, EXTRA_TURNS, OFFSCREEN_LIMIT, VISIBLE);
      const cellByIndexNew = cellBySlot.slice();
      for (let i = 0; i < STRIP_LENGTH; i += 1) {
        const row = stopNew.finalRows[i];
        if (row >= 0) {
          cellByIndexNew[i] = newGrid[0][row];
        }
      }
      assert.deepEqual(
        visibleCellsAtScroll(stopNew.indices, stopNew.targetScroll, PITCH, VISIBLE, cellByIndexNew),
        newGrid[0],
        `col 0 起轉後停輪應等於新 grid`,
      );
    }
  }
});

test('轉動回收：advanceStrip 後 indices 仍為 mod stripLength 的排列，停輪仍對齊 grid', () => {
  const grid = makeGrid(3);
  const state = createStripState(STRIP_LENGTH);
  for (let step = 0; step < 40; step += 1) {
    const recycled = advanceStrip(state, 137.5, PITCH, STRIP_LENGTH, OFFSCREEN_LIMIT);
    assert.ok(Array.isArray(recycled));
    const mods = state.indices.map((idx) => ((idx % STRIP_LENGTH) + STRIP_LENGTH) % STRIP_LENGTH).sort((a, b) => a - b);
    assert.deepEqual(mods, [0, 1, 2, 3, 4, 5, 6, 7]);
  }
  const plan = planStop(state, PITCH, STRIP_LENGTH, EXTRA_TURNS, OFFSCREEN_LIMIT, VISIBLE);
  const cellByIndex: (Cell | null)[] = new Array<Cell | null>(STRIP_LENGTH).fill(null);
  for (let i = 0; i < STRIP_LENGTH; i += 1) {
    const row = plan.finalRows[i];
    if (row >= 0) {
      cellByIndex[i] = grid[0][row];
    }
  }
  assert.deepEqual(visibleCellsAtScroll(plan.indices, plan.targetScroll, PITCH, VISIBLE, cellByIndex), grid[0]);
});
