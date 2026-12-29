// 純邏輯測試：連線判定、Scatter、收集、倍率進度
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BET_LEVELS,
  BOARD_COLUMNS,
  BOARD_ROWS,
  INITIAL_BALANCE,
  isDebugFeatureAllowed,
  isLocalDebugHost,
  LINES,
  LINE_COUNT,
  LINE_PAYOUTS,
  MONEY_MULTIPLIERS,
  MULTIPLIER_UPGRADE_PROGRESS,
  SCATTER_AWARDS,
  shouldShowDebugPanel,
  SYMBOL_WEIGHTS,
} from '../assets/scripts/common/slot53Config';
import {
  countScatters,
  evaluateGrid,
  evaluateLine,
  evaluateLineWins,
  evaluateMoneyCollection,
  evaluateScatters,
  getScatterAward,
  hasWild,
  lineBetOf,
} from '../assets/scripts/server/evaluator';
import { FreeGameState } from '../assets/scripts/server/freeGameState';
import { roundMoney } from '../assets/scripts/server/wallet';
import { blankGrid, setLine, put } from './helpers';

const ROW0_LINE = 1; // 連線 2：0-0-0-0-0

test('設定檔：5 欄 × 3 列、10 條連線定義與規格一致', () => {
  assert.equal(BOARD_COLUMNS, 5);
  assert.equal(BOARD_ROWS, 3);
  assert.equal(LINE_COUNT, 10);
  assert.equal(LINES.length, 10);
  assert.deepEqual(
    LINES.map((line) => line.join('')),
    [
      '11111',
      '00000',
      '22222',
      '01210',
      '21012',
      '00100',
      '22122',
      '10001',
      '12221',
      '10101',
    ],
  );
  assert.deepEqual(LINE_PAYOUTS.PLANET, [50, 200, 1000]);
  assert.deepEqual(LINE_PAYOUTS.SHIP, [25, 100, 400]);
  assert.deepEqual(LINE_PAYOUTS.ROVER, [15, 60, 250]);
  assert.deepEqual(LINE_PAYOUTS.DRILL, [10, 40, 150]);
  assert.deepEqual(LINE_PAYOUTS.CRYSTAL, [8, 25, 100]);
  assert.deepEqual(LINE_PAYOUTS.GOLD, [5, 20, 80]);
  assert.deepEqual(LINE_PAYOUTS.SILVER, [4, 15, 60]);
  assert.deepEqual(LINE_PAYOUTS.COPPER, [3, 10, 40]);
  assert.equal(SYMBOL_WEIGHTS.PLANET, 3);
  assert.equal(SYMBOL_WEIGHTS.WILD, 3);
  assert.equal(SYMBOL_WEIGHTS.SCATTER, 3);
  assert.equal(SYMBOL_WEIGHTS.MONEY, 3);
  assert.equal(MULTIPLIER_UPGRADE_PROGRESS, 6);
  assert.deepEqual(
    MONEY_MULTIPLIERS.map((item) => [item.multiplier, item.weight]),
    [[0.2, 35], [0.5, 30], [1, 25], [2, 8], [4, 2]],
  );
  assert.equal(MONEY_MULTIPLIERS.reduce((sum, item) => sum + item.weight, 0), 100);
  assert.equal(lineBetOf(50), 5);
  assert.equal(INITIAL_BALANCE, 100_000);
});

test('合法下注與倍率的所有派彩組合皆為整數（含 MONEY 倍數 0.2／0.5）', () => {
  for (const bet of BET_LEVELS) {
    const lineBet = lineBetOf(bet);
    assert.ok(Number.isInteger(lineBet), `bet=${bet} 線注須為整數`);
    for (const pays of Object.values(LINE_PAYOUTS)) {
      for (const pay of pays) {
        for (let multiplier = 1; multiplier <= 10; multiplier += 1) {
          assert.ok(Number.isInteger(lineBet * pay * multiplier), `bet=${bet} 連線派彩須為整數`);
        }
      }
    }
    for (const award of SCATTER_AWARDS) {
      for (let multiplier = 1; multiplier <= 10; multiplier += 1) {
        assert.ok(Number.isInteger(bet * award.payMultiplier * multiplier), `bet=${bet} Scatter 派彩須為整數`);
      }
    }
    for (const item of MONEY_MULTIPLIERS) {
      assert.ok(Number.isInteger(bet * item.multiplier), `bet=${bet} MONEY 倍數 ${item.multiplier} 金額須為整數`);
      assert.ok(Number.isInteger(roundMoney(bet * item.multiplier)));
    }
  }
  const gridLow = blankGrid();
  put(gridLow, 0, 0, { symbol: 'MONEY', moneyMultiplier: 0.2 });
  assert.equal(evaluateMoneyCollection(gridLow, 10, true).collectedMoney, 2);
  const gridHalf = blankGrid();
  put(gridHalf, 0, 0, { symbol: 'MONEY', moneyMultiplier: 0.5 });
  assert.equal(evaluateMoneyCollection(gridHalf, 10, true).collectedMoney, 5);
});

test('除錯入口：僅嚴格本機（大小寫無關）與編輯器預覽允許；debug=0/false 隱藏、非本機一律忽略', () => {
  for (const host of ['localhost', 'LOCALHOST', '127.0.0.1', '::1', '[::1]']) {
    assert.equal(isLocalDebugHost(host), true, `${host} 應視為本機`);
    assert.equal(isDebugFeatureAllowed(host, false), true, `${host} 應允許除錯功能`);
    assert.equal(shouldShowDebugPanel(host, false, undefined), true, `${host} 未指定 debug 預設顯示`);
    assert.equal(shouldShowDebugPanel(host, false, ''), true, `${host} debug=空值顯示`);
    assert.equal(shouldShowDebugPanel(host, false, '1'), true, `${host} debug=1 顯示`);
    assert.equal(shouldShowDebugPanel(host, false, 'true'), true, `${host} debug=true 顯示`);
    assert.equal(shouldShowDebugPanel(host, false, '0'), false, `${host} debug=0 隱藏`);
    assert.equal(shouldShowDebugPanel(host, false, 'false'), false, `${host} debug=false 隱藏`);
  }
  for (const host of ['', undefined, null, 'localhost.example.com', 'evil.localhost', '127.0.0.1.example.com', '::2']) {
    assert.equal(isLocalDebugHost(host), false, `${String(host)} 不得視為本機`);
    assert.equal(isDebugFeatureAllowed(host, false), false, `${String(host)} 不得允許除錯功能`);
    for (const debugParam of [undefined, '', '1', 'true', '0', 'false']) {
      assert.equal(shouldShowDebugPanel(host, false, debugParam), false, `${String(host)} 任何 debug 參數都忽略`);
    }
  }
  // 編輯器預覽（CC_EDITOR）不依賴 hostname，空字串也允許；?debug=0/false 仍可隱藏浮層
  assert.equal(isDebugFeatureAllowed('', true), true);
  assert.equal(isDebugFeatureAllowed('localhost.example.com', true), true);
  assert.equal(shouldShowDebugPanel('', true, undefined), true);
  assert.equal(shouldShowDebugPanel('', true, '1'), true);
  assert.equal(shouldShowDebugPanel('', true, '0'), false);
  assert.equal(shouldShowDebugPanel('', true, 'false'), false);
});

test('連線判定：3／4／5 連派彩與格子座標', () => {
  const lineBet = 5;

  const grid3 = blankGrid();
  setLine(grid3, ROW0_LINE, ['PLANET', 'PLANET', 'PLANET', 'COPPER', 'COPPER']);
  const win3 = evaluateLine(grid3, ROW0_LINE, lineBet);
  assert.ok(win3);
  assert.equal(win3.symbol, 'PLANET');
  assert.equal(win3.count, 3);
  assert.equal(win3.amount, 250); // 50 × 5
  assert.deepEqual(win3.cells, [[0, 0], [1, 0], [2, 0]]);

  const grid4 = blankGrid();
  setLine(grid4, ROW0_LINE, ['SHIP', 'SHIP', 'SHIP', 'SHIP', 'COPPER']);
  const win4 = evaluateLine(grid4, ROW0_LINE, lineBet);
  assert.ok(win4);
  assert.equal(win4.symbol, 'SHIP');
  assert.equal(win4.count, 4);
  assert.equal(win4.amount, 500); // 100 × 5

  const grid5 = blankGrid();
  setLine(grid5, ROW0_LINE, ['DRILL', 'DRILL', 'DRILL', 'DRILL', 'DRILL']);
  const win5 = evaluateLine(grid5, ROW0_LINE, lineBet);
  assert.ok(win5);
  assert.equal(win5.symbol, 'DRILL');
  assert.equal(win5.count, 5);
  assert.equal(win5.amount, 750); // 150 × 5
});

test('連線判定：WILD 代替一般符號', () => {
  const grid = blankGrid();
  setLine(grid, ROW0_LINE, ['WILD', 'SHIP', 'SHIP', 'COPPER', 'COPPER']);
  const win = evaluateLine(grid, ROW0_LINE, 5);
  assert.ok(win);
  assert.equal(win.symbol, 'SHIP');
  assert.equal(win.count, 3);
  assert.equal(win.amount, 125); // SHIP 3 連 25 × 5
  assert.deepEqual(win.cells, [[0, 0], [1, 0], [2, 0]]);
});

test('連線判定：WILD 開頭同時可判時取金額高者', () => {
  // 3 個 WILD + 2 個銅礦：銅礦 5 連（40）< 星球 3 連（50）→ 取星球 3 連
  const gridA = blankGrid();
  setLine(gridA, ROW0_LINE, ['WILD', 'WILD', 'WILD', 'COPPER', 'COPPER']);
  const winA = evaluateLine(gridA, ROW0_LINE, 5);
  assert.ok(winA);
  assert.equal(winA.symbol, 'PLANET');
  assert.equal(winA.count, 3);
  assert.equal(winA.amount, 250);
  assert.deepEqual(winA.cells, [[0, 0], [1, 0], [2, 0]]);

  // 4 個 WILD + 採礦船：星球 4 連（200）< 採礦船 5 連（400）→ 取採礦船 5 連
  const gridB = blankGrid();
  setLine(gridB, ROW0_LINE, ['WILD', 'WILD', 'WILD', 'WILD', 'SHIP']);
  const winB = evaluateLine(gridB, ROW0_LINE, 5);
  assert.ok(winB);
  assert.equal(winB.symbol, 'SHIP');
  assert.equal(winB.count, 5);
  assert.equal(winB.amount, 2000);
  assert.deepEqual(winB.cells, [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
});

test('連線判定：整線 5 個 WILD 以星球 5 連計', () => {
  const grid = blankGrid();
  setLine(grid, ROW0_LINE, ['WILD', 'WILD', 'WILD', 'WILD', 'WILD']);
  const win = evaluateLine(grid, ROW0_LINE, 5);
  assert.ok(win);
  assert.equal(win.symbol, 'PLANET');
  assert.equal(win.count, 5);
  assert.equal(win.amount, 5000); // 1000 × 5
});

test('連線判定：WILD 不代替 SCATTER／MONEY', () => {
  const gridScatter = blankGrid();
  setLine(gridScatter, ROW0_LINE, ['WILD', 'WILD', 'SCATTER', 'COPPER', 'COPPER']);
  assert.equal(evaluateLine(gridScatter, ROW0_LINE, 5), null);

  const gridMoney = blankGrid();
  put(gridMoney, 2, 0, { symbol: 'MONEY', moneyMultiplier: 2 });
  setLine(gridMoney, ROW0_LINE, ['WILD', 'WILD', 'MONEY', 'COPPER', 'COPPER']);
  // setLine 已把 col2 換成 MONEY（無 moneyMultiplier 不影響連線判定）
  assert.equal(evaluateLine(gridMoney, ROW0_LINE, 5), null);
});

test('連線判定：斷線或未從左起不派彩', () => {
  const broken = blankGrid();
  setLine(broken, ROW0_LINE, ['PLANET', 'PLANET', 'COPPER', 'PLANET', 'PLANET']);
  assert.equal(evaluateLine(broken, ROW0_LINE, 5), null);

  const rightOnly = blankGrid();
  setLine(rightOnly, ROW0_LINE, ['COPPER', 'PLANET', 'PLANET', 'PLANET', 'COPPER']);
  assert.equal(evaluateLine(rightOnly, ROW0_LINE, 5), null);

  const tooShort = blankGrid();
  setLine(tooShort, ROW0_LINE, ['PLANET', 'PLANET', 'COPPER', 'COPPER', 'COPPER']);
  assert.equal(evaluateLine(tooShort, ROW0_LINE, 5), null);
});

test('連線判定：同線只取最高一組、每線最多一個 LineWin', () => {
  const grid = blankGrid();
  setLine(grid, ROW0_LINE, ['PLANET', 'PLANET', 'PLANET', 'PLANET', 'SHIP']);
  const wins = evaluateLineWins(grid, 50, 1);
  const target = wins.filter((w) => w.lineIndex === ROW0_LINE);
  assert.equal(target.length, 1);
  assert.equal(target[0].symbol, 'PLANET');
  assert.equal(target[0].count, 4);
  assert.equal(target[0].amount, 1000); // 200 × 5

  const lineIndexes = new Set(wins.map((w) => w.lineIndex));
  assert.equal(lineIndexes.size, wins.length, '同一線不得重複派彩');
});

test('連線判定：倍率套用到連線派彩', () => {
  const grid = blankGrid();
  setLine(grid, ROW0_LINE, ['PLANET', 'PLANET', 'PLANET', 'COPPER', 'COPPER']);
  const win = evaluateLine(grid, ROW0_LINE, 5, 3);
  assert.ok(win);
  assert.equal(win.amount, 750); // 250 × 3
});

test('Scatter：3／4／5 個派彩與免費次數', () => {
  assert.equal(getScatterAward(0), null);
  assert.equal(getScatterAward(2), null);
  assert.deepEqual(getScatterAward(3), { count: 3, payMultiplier: 2, freeSpins: 8 });
  assert.deepEqual(getScatterAward(4), { count: 4, payMultiplier: 10, freeSpins: 12 });
  assert.deepEqual(getScatterAward(5), { count: 5, payMultiplier: 50, freeSpins: 15 });
  assert.deepEqual(getScatterAward(7), { count: 5, payMultiplier: 50, freeSpins: 15 });

  const grid = blankGrid();
  put(grid, 0, 0, { symbol: 'SCATTER' });
  put(grid, 1, 1, { symbol: 'SCATTER' });
  put(grid, 2, 2, { symbol: 'SCATTER' });

  assert.equal(countScatters(grid), 3);
  let res = evaluateScatters(grid, 50, 1);
  assert.equal(res.scatterCount, 3);
  assert.equal(res.scatterWin, 100); // 50 × 2
  assert.equal(res.freeSpinsAwarded, 8);

  // 4 個
  put(grid, 3, 0, { symbol: 'SCATTER' });
  res = evaluateScatters(grid, 50, 1);
  assert.equal(res.scatterCount, 4);
  assert.equal(res.scatterWin, 500); // 50 × 10
  assert.equal(res.freeSpinsAwarded, 12);

  // 5 個
  put(grid, 4, 2, { symbol: 'SCATTER' });
  res = evaluateScatters(grid, 50, 1);
  assert.equal(res.scatterCount, 5);
  assert.equal(res.scatterWin, 2500); // 50 × 50
  assert.equal(res.freeSpinsAwarded, 15);

  // 倍率套用
  const grid3 = blankGrid();
  put(grid3, 0, 0, { symbol: 'SCATTER' });
  put(grid3, 1, 1, { symbol: 'SCATTER' });
  put(grid3, 2, 2, { symbol: 'SCATTER' });
  assert.equal(evaluateScatters(grid3, 50, 3).scatterWin, 300);

  // 設定檔同步
  assert.deepEqual(
    SCATTER_AWARDS.map((a) => [a.count, a.payMultiplier, a.freeSpins]),
    [[3, 2, 8], [4, 10, 12], [5, 50, 15]],
  );
});

test('收集：基本局無 WILD 不收集', () => {
  const grid = blankGrid();
  put(grid, 0, 0, { symbol: 'MONEY', moneyMultiplier: 2 });
  put(grid, 1, 1, { symbol: 'MONEY', moneyMultiplier: 3 });
  assert.equal(hasWild(grid), false);
  const money = evaluateMoneyCollection(grid, 50, false);
  assert.equal(money.collectedMoney, 0);
  assert.equal(money.collectedCount, 0);
});

test('收集：基本局有 WILD 全收集，多個 WILD 不重複', () => {
  const grid = blankGrid();
  put(grid, 0, 0, { symbol: 'MONEY', moneyMultiplier: 2 });
  put(grid, 1, 1, { symbol: 'MONEY', moneyMultiplier: 3 });
  put(grid, 2, 2, { symbol: 'WILD' });
  let money = evaluateMoneyCollection(grid, 50, false);
  assert.equal(money.collectedMoney, 250); // (2+3) × 50
  assert.equal(money.collectedCount, 2);

  // 多個 WILD 不重複收集
  put(grid, 3, 2, { symbol: 'WILD' });
  put(grid, 4, 2, { symbol: 'WILD' });
  put(grid, 4, 0, { symbol: 'WILD' });
  money = evaluateMoneyCollection(grid, 50, false);
  assert.equal(money.collectedMoney, 250);
  assert.equal(money.collectedCount, 2);
});

test('收集：免費局自動收集（不需 WILD）', () => {
  const grid = blankGrid();
  put(grid, 0, 0, { symbol: 'MONEY', moneyMultiplier: 2 });
  assert.equal(hasWild(grid), false);
  const money = evaluateMoneyCollection(grid, 50, true);
  assert.equal(money.collectedMoney, 100);
  assert.equal(money.collectedCount, 1);
});

test('收集：免費局倍率只套用到連線與 Scatter，不套用收集金額', () => {
  const grid = blankGrid();
  put(grid, 0, 0, { symbol: 'MONEY', moneyMultiplier: 5 });
  put(grid, 1, 0, { symbol: 'MONEY', moneyMultiplier: 3 });
  put(grid, 2, 0, { symbol: 'MONEY', moneyMultiplier: 2 });
  put(grid, 3, 0, { symbol: 'MONEY', moneyMultiplier: 1 });
  put(grid, 2, 1, { symbol: 'WILD' });
  const evaluation = evaluateGrid(grid, 50, 3, true);
  assert.equal(evaluation.collectedMoney, 550); // (5+3+2+1) × 50，未乘倍率
  assert.equal(evaluation.collectedCount, 4);

  // totalWin = lineWins 合計 + scatterWin + collectedMoney（收集金額不再乘倍率）
  const lineWinSum = evaluation.lineWins.reduce((sum, win) => sum + win.amount, 0);
  assert.equal(evaluation.totalWin, lineWinSum + evaluation.scatterWin + 550);

  // 連線派彩本身確實已乘 ×3
  const baseLineWins = evaluateLineWins(grid, 50, 1);
  assert.equal(evaluation.lineWins.length, baseLineWins.length);
  for (let i = 0; i < baseLineWins.length; i += 1) {
    assert.equal(evaluation.lineWins[i].amount, baseLineWins[i].amount * 3);
  }
});

test('倍率進度：每收集 6 個升級、進度歸零、倍率上限 ×10', () => {
  const state = new FreeGameState();
  state.start(10, 50);
  assert.equal(state.multiplier, 1);
  assert.equal(state.progress, 0);
  assert.equal(state.isActive(), true);

  state.recordMoney(5);
  assert.equal(state.multiplier, 1);
  assert.equal(state.progress, 5);

  state.recordMoney(1);
  assert.equal(state.multiplier, 2, '滿 6 個升級');
  assert.equal(state.progress, 0, '升級後進度歸零');

  state.recordMoney(6);
  assert.equal(state.multiplier, 3);

  state.recordMoney(9); // 6 個升一級、餘 3 進度
  assert.equal(state.multiplier, 4);
  assert.equal(state.progress, 3);

  state.recordMoney(3); // 補滿 6 個再升一級
  assert.equal(state.multiplier, 5);
  assert.equal(state.progress, 0);

  // 推到上限：目前 ×5，再 30 個 → ×10
  state.recordMoney(30);
  assert.equal(state.multiplier, 10);
  assert.equal(state.progress, 0);

  state.recordMoney(5);
  assert.equal(state.multiplier, 10, '上限 ×10 不再升級');
  assert.ok(state.progress <= 5, '進度維持 0 到（門檻−1）');

  // 精準上限測試：×9 + 5 進度，再收 1 個會升到 ×10
  const capped = new FreeGameState();
  capped.start(10, 50);
  capped.recordMoney(53); // 8 次升級（48 個）→ ×9，餘 5 進度
  assert.equal(capped.multiplier, 9);
  assert.equal(capped.progress, 5);
  capped.recordMoney(1);
  assert.equal(capped.multiplier, 10);
  assert.equal(capped.progress, 0);
  capped.recordMoney(1);
  assert.equal(capped.multiplier, 10);
  assert.ok(capped.progress <= 5);
});

test('倍率進度：再觸發累加、累積派彩、免費結束重置', () => {
  const state = new FreeGameState();
  state.start(10, 50);
  state.consumeSpin();
  assert.equal(state.remaining, 9);
  state.addRetrigger(10);
  assert.equal(state.remaining, 19);
  state.accumulate(100.5);
  state.accumulate(20);
  assert.equal(state.totalWin, 120.5);

  state.recordMoney(6);
  assert.equal(state.multiplier, 2);
  state.end();
  assert.equal(state.remaining, 0);
  assert.equal(state.multiplier, 1);
  assert.equal(state.progress, 0);
  assert.equal(state.totalWin, 0);
  assert.equal(state.bet, 0);
  assert.equal(state.isActive(), false);
});
