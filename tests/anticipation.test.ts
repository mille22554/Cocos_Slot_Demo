// SCATTER 期待演出邏輯測試：單欄接棒、空檔、集滿 3 顆、最終落空與急停清除
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANTICIPATION_FX_DEFAULT_FADE_MS,
  AnticipationController,
  AnticipationFxTimeline,
  anticipationStopEase,
  findAnticipationTriggerCol,
  gridScatterCount,
  gridTriggersScatterFreeGame,
} from '../assets/scripts/common/anticipation';
import type { AnticipationCellLike } from '../assets/scripts/common/anticipation';
import { DEFAULT_BET } from '../assets/scripts/common/slot53Config';
import { Slot53Server } from '../assets/scripts/server/slot53Server';

const COLS = 5;
const ROWS = 3;

function emptyGrid(): AnticipationCellLike[][] {
  return Array.from({ length: COLS }, () =>
    Array.from({ length: ROWS }, () => ({ symbol: 'COPPER' }) as AnticipationCellLike),
  );
}

function scatterGrid(positions: readonly (readonly [number, number])[]): AnticipationCellLike[][] {
  const grid = emptyGrid();
  for (const [col, row] of positions) {
    grid[col][row] = { symbol: 'SCATTER' };
  }
  return grid;
}

function noScatterColumn(): AnticipationCellLike[] {
  return [{ symbol: 'COPPER' }, { symbol: 'GOLD' }, { symbol: 'WILD' }];
}

function columnWithScatter(count: number): AnticipationCellLike[] {
  return Array.from({ length: ROWS }, (_, row) => ({
    symbol: row < count ? 'SCATTER' : 'COPPER',
  })) as AnticipationCellLike[];
}

test('單欄聚焦與接棒：只亮即將停下的欄，空檔只熄框且壓暗／脈動維持', () => {
  const ctrl = new AnticipationController(COLS);
  const start = ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  assert.deepEqual(start, { type: 'focus', col: 1 });
  let state = ctrl.getViewState();
  assert.equal(state.phase, 'focus');
  assert.equal(state.frameCol, 1, '只聚焦即將停下的第 2 欄');
  assert.equal(state.focusCol, 1);
  assert.equal(state.spotlight, true);
  assert.equal(state.pulse, true);
  assert.equal(state.strong, false, '後面還有未停欄位，非強階');

  // 聚焦欄落空：立即熄框進入空檔，壓暗與已停 SCATTER 脈動維持
  const miss = ctrl.onColumnSettled(1, noScatterColumn(), 150);
  assert.equal(miss.type, 'gap');
  assert.equal(miss.gapMs, 150);
  state = ctrl.getViewState();
  assert.equal(state.phase, 'gap');
  assert.equal(state.active, true);
  assert.equal(state.frameCol, -1, '空檔只熄框');
  assert.equal(state.spotlight, true, '空檔期間壓暗維持');
  assert.equal(state.pulse, true, '空檔期間已停 SCATTER 脈動維持');

  // 空檔結束接棒下一欄
  const baton = ctrl.onGapElapsed(() => true);
  assert.deepEqual(baton, { type: 'focus', col: 2 });
  state = ctrl.getViewState();
  assert.equal(state.frameCol, 2);
  assert.equal(state.spotlight, true);
  assert.equal(state.pulse, true);
});

test('前兩欄各出 1 顆：第 2 欄停妥累計 2 顆才開始期待；不限欄號亦可觸發', () => {
  const ctrl = new AnticipationController(COLS);
  const first = ctrl.onColumnSettled(0, columnWithScatter(1));
  assert.equal(first.type, 'idle');
  assert.equal(ctrl.getViewState().active, false);

  const second = ctrl.onColumnSettled(1, columnWithScatter(1));
  assert.deepEqual(second, { type: 'focus', col: 2 });
  assert.equal(ctrl.getViewState().frameCol, 2);

  // 非前兩欄：第 2 欄與第 4 欄各 1 顆 → 第 4 欄停妥後（累計 2），聚焦最後一欄
  const late = new AnticipationController(COLS);
  assert.equal(late.onColumnSettled(0, noScatterColumn()).type, 'idle');
  assert.equal(late.onColumnSettled(1, columnWithScatter(1)).type, 'idle');
  assert.equal(late.onColumnSettled(2, noScatterColumn()).type, 'idle');
  assert.deepEqual(late.onColumnSettled(3, columnWithScatter(1)), { type: 'focus', col: 4 });
  assert.equal(late.getViewState().strong, true, '最後一個未停欄位為強階');
});

test('1 顆直接跳 3 顆不觸發期待；前綴判定嚴格 === 2 且後面要有欄位', () => {
  const ctrl = new AnticipationController(COLS);
  assert.equal(ctrl.onColumnSettled(0, columnWithScatter(1)).type, 'idle');
  const jump = ctrl.onColumnSettled(1, columnWithScatter(2));
  assert.equal(jump.type, 'idle');
  const state = ctrl.getViewState();
  assert.equal(ctrl.getScatterCount(), 3);
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);
  assert.equal(state.phase, 'idle');

  // 單欄一次出兩顆：累計 === 2 且後面有欄位 → 該欄停妥即期待
  const sameCol = scatterGrid([[0, 0], [0, 2], [3, 1]]);
  assert.equal(findAnticipationTriggerCol(sameCol, 'SCATTER'), 0);
  // 前綴跳過 2（1 → 3）→ 不觸發
  const skipTwo = scatterGrid([[0, 0], [1, 0], [1, 1]]);
  assert.equal(findAnticipationTriggerCol(skipTwo, 'SCATTER'), -1);
  // 累計到 2 但已是最後一欄 → 後面無欄位，不觸發
  const lastCol = scatterGrid([[3, 0], [4, 0], [4, 2]]);
  assert.equal(findAnticipationTriggerCol(lastCol, 'SCATTER'), -1);
  // 第 2、4 欄各 1 顆 → 第 4 欄（索引 3）停妥後觸發
  assert.equal(findAnticipationTriggerCol(scatterGrid([[1, 0], [3, 1], [4, 2]]), 'SCATTER'), 3);
  // 全盤只有 2 顆仍依規則進入期待，後續落空走最終落空收尾
  const twoOnly = scatterGrid([[0, 0], [1, 1]]);
  assert.equal(findAnticipationTriggerCol(twoOnly, 'SCATTER'), 1);
});

test('提前集滿 3 顆：第 3 顆停穩當下解除框／壓暗／脈動，後續欄位不再期待', () => {
  const ctrl = new AnticipationController(COLS);
  assert.deepEqual(ctrl.onColumnSettled(0, columnWithScatter(2), 150), { type: 'focus', col: 1 });
  const done = ctrl.onColumnSettled(1, columnWithScatter(1), 150);
  assert.deepEqual(done, { type: 'complete', col: 1 });
  let state = ctrl.getViewState();
  assert.equal(state.phase, 'complete');
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);
  assert.equal(state.strong, false);
  assert.equal(state.scatterCount, 3);

  // 剩餘欄位停妥不再進入期待
  assert.equal(ctrl.onColumnSettled(2, noScatterColumn(), 150).type, 'noop');
  assert.equal(ctrl.onColumnSettled(3, noScatterColumn(), 150).type, 'noop');
  assert.equal(ctrl.onColumnSettled(4, noScatterColumn(), 150).type, 'noop');
  state = ctrl.getViewState();
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
});

test('空檔期間集滿 3 顆：立即走集滿收尾並取消接棒計時器', () => {
  const ctrl = new AnticipationController(COLS);
  ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  const miss = ctrl.onColumnSettled(1, noScatterColumn(), 150);
  assert.equal(miss.type, 'gap');
  assert.equal(ctrl.getViewState().phase, 'gap');

  // 空檔期間另一欄停妥並帶入第 3 顆
  const done = ctrl.onColumnSettled(2, columnWithScatter(1), 150);
  assert.deepEqual(done, { type: 'complete', col: 2 });
  const state = ctrl.getViewState();
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);

  // 原接棒計時器即使到點也不能再亮框
  assert.deepEqual(ctrl.onGapElapsed(() => true), { type: 'noop' });
  assert.equal(ctrl.getViewState().phase, 'complete');
  assert.equal(ctrl.getViewState().frameCol, -1);
});

test('空檔中急停：不殘留框／壓暗／脈動，接棒計時器失效', () => {
  const ctrl = new AnticipationController(COLS);
  ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  assert.equal(ctrl.onColumnSettled(1, noScatterColumn(), 150).type, 'gap');
  assert.equal(ctrl.getViewState().phase, 'gap');

  const stop = ctrl.onQuickStop();
  assert.deepEqual(stop, { type: 'quick-stop' });
  const state = ctrl.getViewState();
  assert.equal(state.phase, 'cancelled');
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
  assert.equal(state.focusCol, -1);
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);
  assert.equal(state.strong, false);

  assert.deepEqual(ctrl.onGapElapsed(() => true), { type: 'noop' });
  assert.equal(ctrl.onColumnSettled(2, noScatterColumn(), 150).type, 'noop');
  assert.equal(ctrl.getViewState().active, false);
  assert.equal(ctrl.getViewState().frameCol, -1);
});

test('急停命中 3 顆：期待清除但最終盤面仍正常觸發免費遊戲', async () => {
  const ctrl = new AnticipationController(COLS);
  ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  assert.equal(ctrl.getViewState().frameCol, 1);
  ctrl.onQuickStop();
  assert.equal(ctrl.getViewState().active, false);
  assert.equal(ctrl.getViewState().spotlight, false);
  assert.equal(ctrl.getViewState().pulse, false);

  const server = new Slot53Server({ seed: 20261224, delayMinMs: 0, delayMaxMs: 0, debugMode: true });
  const result = await server.spin({ bet: DEFAULT_BET, debugScenario: 'trigger-free' });
  assert.equal(result.freeGame.triggered, true, '最終盤面 3+ SCATTER 不可被急停吞掉觸發流程');
  assert.ok(gridScatterCount(result.grid, 'SCATTER') >= 3);
  assert.equal(gridTriggersScatterFreeGame(result.grid, 'SCATTER'), true);
  // 急停後控制器不再對同一盤面產生期待收尾事件
  assert.equal(ctrl.onGapElapsed(() => true).type, 'noop');
});

test('接棒時該欄已停妥：不亮框並改走最終欄落空收尾（三者歸零）', () => {
  // 情境 A：空檔期間其餘欄位都已停妥
  const a = new AnticipationController(COLS);
  a.onColumnSettled(0, columnWithScatter(2), 150);
  assert.equal(a.onColumnSettled(1, noScatterColumn(), 150).type, 'gap');
  a.onColumnSettled(2, noScatterColumn(), 150);
  a.onColumnSettled(3, noScatterColumn(), 150);
  a.onColumnSettled(4, noScatterColumn(), 150);
  const finalA = a.onGapElapsed(() => true);
  assert.deepEqual(finalA, { type: 'final-miss' });
  let state = a.getViewState();
  assert.equal(state.phase, 'miss');
  assert.equal(state.active, false);
  assert.equal(state.frameCol, -1);
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);

  // 情境 B：目標欄未停妥事件，但二次檢查已不在轉動中；其後也無其他欄位
  const b = new AnticipationController(COLS);
  b.onColumnSettled(0, columnWithScatter(2), 150);
  assert.equal(b.onColumnSettled(1, noScatterColumn(), 150).type, 'gap');
  b.onColumnSettled(3, noScatterColumn(), 150);
  b.onColumnSettled(4, noScatterColumn(), 150);
  const finalB = b.onGapElapsed((col) => col !== 2);
  assert.deepEqual(finalB, { type: 'final-miss' });
  state = b.getViewState();
  assert.equal(state.frameCol, -1, '已停妥欄位不亮框');
  assert.equal(state.spotlight, false);
  assert.equal(state.pulse, false);

  // 情境 C：目標欄已停妥但後面還有轉動中欄位 → 跳過已停妥欄，聚焦下一個轉動中欄位
  const c = new AnticipationController(COLS);
  c.onColumnSettled(0, columnWithScatter(2), 150);
  assert.equal(c.onColumnSettled(1, noScatterColumn(), 150).type, 'gap');
  assert.deepEqual(c.onGapElapsed((col) => col === 3), { type: 'focus', col: 3 });
  assert.equal(c.getViewState().frameCol, 3);
});

test('最終欄落空：空檔維持聚光燈／脈動，收尾三者歸零且脈動平滑回 1.0', () => {
  const ctrl = new AnticipationController(COLS);
  ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  let transition = ctrl.onColumnSettled(1, noScatterColumn(), 150);
  assert.equal(transition.type, 'gap');
  for (let col = 2; col <= 4; col += 1) {
    transition = ctrl.onGapElapsed(() => true);
    assert.deepEqual(transition, { type: 'focus', col });
    const focusState = ctrl.getViewState();
    assert.equal(focusState.frameCol, col);
    assert.equal(focusState.strong, col === 4, '只有最後一個未停欄位進入強階');
    const miss = ctrl.onColumnSettled(col, noScatterColumn(), 150);
    assert.equal(miss.type, 'gap');
    const gapState = ctrl.getViewState();
    assert.equal(gapState.frameCol, -1);
    assert.equal(gapState.spotlight, true);
    assert.equal(gapState.pulse, true);
    if (col < 3) {
      assert.equal(gapState.strong, false, `尚有多個未停欄位（col ${col}）`);
    } else if (col === 3) {
      assert.equal(gapState.strong, true, '只剩最後一個未停欄位，空檔期間已進入強階');
    } else {
      assert.equal(gapState.strong, false, '全部欄位已停妥，無未停欄位');
    }
  }
  // 最後一欄落空、空檔結束 → 最終欄落空收尾
  const finish = ctrl.onGapElapsed(() => true);
  assert.deepEqual(finish, { type: 'final-miss' });
  const finalState = ctrl.getViewState();
  assert.equal(finalState.phase, 'miss');
  assert.equal(finalState.active, false);
  assert.equal(finalState.frameCol, -1);
  assert.equal(finalState.spotlight, false);
  assert.equal(finalState.pulse, false);
  assert.equal(finalState.strong, false);
  assert.equal(finalState.scatterCount, 2);
});

test('光效時間軸：正常淡出／空檔不指舊欄、集滿暖金閃光退場、急停 0ms 硬復原無殘留', () => {
  const timeline = new AnticipationFxTimeline();
  const ctrl = new AnticipationController(COLS);
  ctrl.onColumnSettled(0, columnWithScatter(2), 150);
  timeline.sync(ctrl.getViewState());
  assert.equal(timeline.getAlpha(), 1);
  assert.equal(timeline.getFocusCol(), 1);
  assert.equal(timeline.isArcsOn(), true);
  assert.equal(timeline.hasResidual(), true);

  // 空檔：連線立刻關閉不指舊欄，其餘光效淡出 ≤ 空檔長度
  const miss = ctrl.onColumnSettled(1, noScatterColumn(), 150);
  assert.equal(miss.type, 'gap');
  timeline.sync(ctrl.getViewState(), { fadeMs: 150 });
  assert.equal(timeline.isArcsOn(), false, '空檔期間引力連線不得指舊欄');
  assert.equal(timeline.getAlpha(), 1, '淡出起點仍為 1');
  timeline.tick(75);
  assert.ok(Math.abs(timeline.getAlpha() - 0.5) < 1e-6, '淡出中段應約 0.5');
  timeline.tick(75);
  assert.equal(timeline.getAlpha(), 0);
  assert.equal(timeline.getFocusCol(), -1, '淡出結束後不得殘留舊欄');
  assert.equal(timeline.hasResidual(), false);

  // 急速空檔 fadeMs=0：直接熄滅，不殘留
  timeline.sync({ ...ctrl.getViewState(), phase: 'focus', active: true, focusCol: 2, frameCol: 2 });
  assert.equal(timeline.getAlpha(), 1);
  timeline.sync({ ...ctrl.getViewState(), phase: 'gap', active: true, focusCol: -1, frameCol: -1 }, { fadeMs: 0 });
  assert.equal(timeline.getAlpha(), 0);
  assert.equal(timeline.getFocusCol(), -1);
  assert.equal(timeline.isArcsOn(), false);
  assert.equal(timeline.hasResidual(), false);

  // 集滿 3 顆：暖金閃光與光效淡出同步退場
  timeline.sync({ ...ctrl.getViewState(), phase: 'focus', active: true, focusCol: 2, frameCol: 2 });
  timeline.sync({ ...ctrl.getViewState(), phase: 'complete', active: false, focusCol: -1, frameCol: -1 });
  assert.ok(timeline.getFlashAlpha() > 0, '集滿時應觸發暖金閃光');
  assert.equal(timeline.getFlashCol(), 2);
  timeline.tick(ANTICIPATION_FX_DEFAULT_FADE_MS / 2);
  assert.ok(timeline.getAlpha() > 0 && timeline.getAlpha() < 1, '正常集滿維持淡出');
  assert.ok(timeline.getFlashAlpha() > 0 && timeline.getFlashAlpha() < 1, '暖金閃光同步退場');
  timeline.tick(ANTICIPATION_FX_DEFAULT_FADE_MS);
  assert.equal(timeline.getAlpha(), 0);
  assert.equal(timeline.getFlashAlpha(), 0);
  assert.equal(timeline.getFlashCol(), -1);
  assert.equal(timeline.hasResidual(), false);

  // 急停／強制中斷：0ms 硬復原，全部殘留立即為 0
  timeline.sync({ ...ctrl.getViewState(), phase: 'focus', active: true, focusCol: 3, frameCol: 3, strong: true });
  assert.equal(timeline.getAlpha(), 1);
  assert.equal(timeline.isStrong(), true);
  timeline.sync({ ...ctrl.getViewState(), phase: 'cancelled', active: false }, { instant: true });
  assert.equal(timeline.getAlpha(), 0, '急停 0ms 後光效 alpha 必為 0');
  assert.equal(timeline.getFocusCol(), -1, '急停 0ms 後不得殘留欄位');
  assert.equal(timeline.isStrong(), false, '急停 0ms 後強階狀態清除');
  assert.equal(timeline.isArcsOn(), false, '急停 0ms 後連線清除');
  assert.equal(timeline.getFlashAlpha(), 0, '急停 0ms 後閃光清除');
  assert.equal(timeline.getFlashCol(), -1);
  assert.equal(timeline.hasResidual(), false, '急停 0ms 硬復原無殘留');
  // 之後 tick 也不能再長出任何光效
  timeline.tick(1000);
  assert.equal(timeline.hasResidual(), false);
});

test('期待停輪進度曲線：0→1 單調遞增，前段中高速、尾段煞車，急速單段減速', () => {
  for (const turbo of [false, true]) {
    let prev = -1;
    for (let i = 0; i <= 20; i += 1) {
      const p = i / 20;
      const v = anticipationStopEase(p, turbo);
      assert.ok(v >= 0 && v <= 1, `進度需在 0..1（p=${p}, v=${v}）`);
      assert.ok(v >= prev, `進度需單調遞增（p=${p}）`);
      prev = v;
    }
    assert.equal(anticipationStopEase(0, turbo), 0);
    assert.equal(anticipationStopEase(1, turbo), 1);
  }
  // 正常：前段 55% 時間已走 72%，之後每段煞車速度遞減
  assert.ok(Math.abs(anticipationStopEase(0.55) - 0.72) < 1e-9);
  const tail1 = anticipationStopEase(0.7) - anticipationStopEase(0.55);
  const tail2 = anticipationStopEase(0.85) - anticipationStopEase(0.7);
  const tail3 = anticipationStopEase(1) - anticipationStopEase(0.85);
  assert.ok(tail1 > tail2 && tail2 > tail3, '尾段逐格煞車速度遞減');
});
