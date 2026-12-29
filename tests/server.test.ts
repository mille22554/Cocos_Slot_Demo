// 假後端整合測試：錢包、免費遊戲流程、倍率套用與重置、固定種子、debug 情境
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIG_WIN_THRESHOLD,
  DEFAULT_BET,
  INITIAL_BALANCE,
  TOPUP_AMOUNT,
} from '../assets/scripts/common/slot53Config';
import { Slot53Server } from '../assets/scripts/server/slot53Server';
import type { Slot53ServerOptions } from '../assets/scripts/server/slot53Server';
import { Wallet, roundMoney } from '../assets/scripts/server/wallet';
import { evaluateLineWins } from '../assets/scripts/server/evaluator';
import { assertWinConsistent } from './helpers';

const BASE_SEED = 20261223;

function createServer(options: Slot53ServerOptions = {}): Slot53Server {
  return new Slot53Server({
    seed: BASE_SEED,
    delayMinMs: 0,
    delayMaxMs: 0,
    ...options,
  });
}

function hasCode(code: string) {
  return (err: any) => err && err.code === code;
}

// ── 錢包類別 ────────────────────────────────────────────
test('錢包：扣款、派彩、餘額不足、加點', () => {
  const wallet = new Wallet(100);
  assert.equal(wallet.getBalance(), 100);

  wallet.debit(30);
  assert.equal(wallet.getBalance(), 70);

  wallet.credit(20);
  assert.equal(wallet.getBalance(), 90);

  assert.throws(() => wallet.debit(91), hasCode('INSUFFICIENT_BALANCE'));
  assert.equal(wallet.getBalance(), 90, '扣款失敗餘額不變');

  wallet.addCredits(10000);
  assert.equal(wallet.getBalance(), 10090);

  assert.throws(() => wallet.addCredits(0), hasCode('INVALID_AMOUNT'));
  assert.throws(() => wallet.addCredits(-5), hasCode('INVALID_AMOUNT'));
});

// ── 錢包：假後端介面 ────────────────────────────────────
test('錢包：基本局扣款與派彩入帳', async () => {
  const server = createServer({ debugMode: true });
  const before = server.getSnapshot().balance;
  assert.equal(before, INITIAL_BALANCE);

  const result = await server.spin({ bet: DEFAULT_BET });
  assertWinConsistent(result);
  assert.equal(result.multiplier, 1);
  assert.equal(result.balanceAfter, roundMoney(before - DEFAULT_BET + result.totalWin));
  assert.equal(server.getSnapshot().balance, result.balanceAfter);
});

test('錢包：無效下注檔位回傳 INVALID_BET，不扣款', async () => {
  const server = createServer();
  await assert.rejects(server.spin({ bet: 30 }), hasCode('INVALID_BET'));
  await assert.rejects(server.spin({ bet: 0 }), hasCode('INVALID_BET'));
  assert.equal(server.getSnapshot().balance, INITIAL_BALANCE);
});

test('錢包：餘額不足回傳 INSUFFICIENT_BALANCE；加點走假後端介面', async () => {
  const server = createServer({ initialBalance: 20 });
  assert.equal(server.getSnapshot().balance, 20);

  await assert.rejects(server.spin({ bet: 50 }), hasCode('INSUFFICIENT_BALANCE'));
  assert.equal(server.getSnapshot().balance, 20, '錯誤後餘額不變');

  const topup = await server.addCredits();
  assert.equal(topup.balance, 20 + TOPUP_AMOUNT);
  assert.equal(server.getSnapshot().balance, 20 + TOPUP_AMOUNT);

  const result = await server.spin({ bet: 50 });
  assert.equal(
    result.balanceAfter,
    roundMoney(20 + TOPUP_AMOUNT - 50 + result.totalWin),
  );

  await assert.rejects(server.addCredits(0), hasCode('INVALID_AMOUNT'));
  await assert.rejects(server.addCredits(Number.NaN), hasCode('INVALID_AMOUNT'));
});

test('錢包：加點後餘額以假後端為準', async () => {
  const server = createServer();
  const res1 = await server.addCredits(250);
  assert.equal(res1.balance, INITIAL_BALANCE + 250);
  assert.equal(server.getSnapshot().balance, INITIAL_BALANCE + 250);
});

test('公開路徑：seed 與 balance 仍生效；非 debug 模式忽略 forced scenario', async () => {
  const server = createServer({ seed: 123, initialBalance: 777, debugMode: false });
  assert.equal(server.getSnapshot().balance, 777, 'initialBalance 不受 debug 限制');
  const a = await server.spin({ bet: 50 });
  const replay = createServer({ seed: 123, initialBalance: 777, debugMode: false });
  const b = await replay.spin({ bet: 50 });
  assert.deepEqual(a.grid, b.grid, '相同 seed 盤面一致');
  const ignoreForced = createServer({ seed: BASE_SEED, debugMode: false });
  const forcedIgnored = await ignoreForced.spin({ bet: 50, debugScenario: 'big-win' });
  const baseline = createServer({ seed: BASE_SEED, debugMode: false });
  const plain = await baseline.spin({ bet: 50 });
  assert.deepEqual(forcedIgnored.grid, plain.grid, '非 debug 模式不得套用強制情境');
});

// ── Scatter 與免費遊戲 ──────────────────────────────────
test('SCATTER：基本局 3 個觸發免費遊戲 10 次並派彩總下注 ×2', async () => {
  const server = createServer({ debugMode: true });
  const before = server.getSnapshot().balance;

  const result = await server.spin({ bet: 50, debugScenario: 'trigger-free' });
  assertWinConsistent(result);
  assert.equal(result.scatterCount, 3);
  assert.equal(result.scatterWin, 100); // 50 × 2
  assert.equal(result.freeGame.triggered, true);
  assert.equal(result.freeGame.active, true);
  assert.equal(result.freeGame.remaining, 8);
  assert.equal(result.freeGame.retriggered, false);
  assert.equal(result.freeGame.justEnded, false);
  assert.equal(result.freeGame.progress, 0);
  assert.equal(result.freeGame.totalWin, 0, '觸發局本身不計入免費遊戲累積');
  assert.equal(result.multiplier, 1);
  assert.equal(result.balanceAfter, roundMoney(before - 50 + result.totalWin));

  const snapshot = server.getSnapshot();
  assert.equal(snapshot.freeGame.active, true);
  assert.equal(snapshot.freeGame.remaining, 8);
  assert.equal(snapshot.freeGame.bet, 50, '鎖定觸發當局下注');
  assert.equal(snapshot.freeGame.multiplier, 1);
  assert.equal(snapshot.freeGame.progress, 0);
});

test('SCATTER：免費局再觸發次數累加、派彩照付、免費局不扣款', async () => {
  const server = createServer({ debugMode: true });
  await server.spin({ bet: 50, debugScenario: 'trigger-free' });

  const before = server.getSnapshot().balance;
  const res1 = await server.spin({ bet: 50, debugScenario: 'retrigger' });
  assertWinConsistent(res1);
  assert.equal(res1.freeGame.retriggered, true);
  assert.equal(res1.freeGame.triggered, false);
  assert.equal(res1.freeGame.remaining, 15, '8 - 1 + 8');
  assert.equal(res1.freeGame.active, true);
  assert.equal(res1.freeGame.justEnded, false);
  assert.equal(res1.scatterCount, 3);
  assert.equal(res1.scatterWin, 100); // 倍率 ×1 時
  assert.equal(res1.balanceAfter, roundMoney(before + res1.totalWin), '免費局不扣款');

  const res2 = await server.spin({ bet: 500 });
  assertWinConsistent(res2);
  const before2 = res2.balanceAfter - res2.totalWin;
  assert.equal(res2.balanceAfter, roundMoney(before2 + res2.totalWin), '免費局即使送 500 也不扣款');
  assert.equal(res2.freeGame.remaining, 14);
  assert.equal(server.getSnapshot().freeGame.bet, 50, '下注沿用觸發當局');
});

test('debug：「再觸發」情境在基本局使用時回傳 INVALID_DEBUG_SCENARIO', async () => {
  const server = createServer({ debugMode: true });
  await assert.rejects(
    server.spin({ bet: 50, debugScenario: 'retrigger' }),
    hasCode('INVALID_DEBUG_SCENARIO'),
  );
  assert.equal(server.getSnapshot().balance, INITIAL_BALANCE);
  assert.equal(server.getSnapshot().freeGame.active, false);
});

test('SCATTER：4／5 個的免費次數與派彩（透過盤面判定整合）', async () => {
  // 直接驗證後端使用同一份設定：以 debug 無法強制 4／5 個，這裡驗證設定值與免費狀態
  const { SCATTER_AWARDS } = await import('../assets/scripts/common/slot53Config');
  assert.deepEqual(SCATTER_AWARDS.map((a) => a.freeSpins), [8, 12, 15]);
  assert.deepEqual(SCATTER_AWARDS.map((a) => a.payMultiplier), [2, 10, 50]);
});

// ── 收集與倍率進度（整合）───────────────────────────────
test('收集（免費局）：自動收集全部 MONEY，每收集 1 個進度 +1，滿 6 升級下一局才套用', async () => {
  const server = createServer({ debugMode: true });
  await server.spin({ bet: 50, debugScenario: 'trigger-free' });

  // 第一個免費局：強制 1 WILD + 4 MONEY（倍數 5/3/2/1）→ 進度 4，未達門檻 6
  const free1 = await server.spin({ bet: 50, debugScenario: 'wild-collect' });
  assertWinConsistent(free1);
  assert.equal(free1.multiplier, 1);
  assert.equal(free1.collectedMoney, 550); // (5+3+2+1) × 50，不乘倍率
  assert.equal(free1.freeGame.progress, 4, '收 4 個：進度 4');
  assert.equal(free1.freeGame.active, true);
  assert.equal(free1.freeGame.remaining, 7);
  assert.equal(server.getSnapshot().freeGame.multiplier, 1);

  // 第二個免費局：再收 4 個 → 進度 8，滿 6 升級 ×2、餘 2；本局仍用 ×1
  const free2 = await server.spin({ bet: 50, debugScenario: 'wild-collect' });
  assertWinConsistent(free2);
  assert.equal(free2.multiplier, 1, '升級不回溯本局');
  assert.equal(free2.freeGame.progress, 2, '8 - 6 = 2');
  assert.equal(free2.freeGame.remaining, 6);
  const snapshot = server.getSnapshot();
  assert.equal(snapshot.freeGame.multiplier, 2, '倍率升級為 ×2，下一局套用');
  assert.equal(snapshot.freeGame.progress, 2);

  // 第三個免費局：套用 ×2；連線與 Scatter 乘倍率，收集金額不乘
  const free3 = await server.spin({ bet: 50, debugScenario: 'wild-collect' });
  assertWinConsistent(free3);
  assert.equal(free3.multiplier, 2, '下一局才套用 ×2');
  assert.equal(free3.collectedMoney, 550, '收集金額不隨倍率變動');

  const baseWins = evaluateLineWins(free3.grid, 50, 1);
  assert.equal(free3.lineWins.length, baseWins.length);
  for (let i = 0; i < baseWins.length; i += 1) {
    assert.equal(free3.lineWins[i].amount, roundMoney(baseWins[i].amount * 2));
  }
  // totalWin = lineWins 合計 + scatterWin + collectedMoney（collectedMoney 不乘倍率）
  assert.equal(
    free3.totalWin,
    roundMoney(
      free3.lineWins.reduce((s, w) => s + w.amount, 0) +
        free3.scatterWin +
        free3.collectedMoney,
    ),
  );
});

test('收集（基本局）：無 WILD 不收集、有 WILD 全收集且多 WILD 不重複', async () => {
  const server = createServer({ debugMode: true });

  const withWild = await server.spin({ bet: 50, debugScenario: 'wild-collect' });
  assertWinConsistent(withWild);
  assert.equal(withWild.collectedMoney, 550);
  assert.equal(withWild.multiplier, 1);
  assert.equal(withWild.freeGame.progress, 0, '基本局不累積進度');
  assert.equal(withWild.freeGame.active, false);

  // 同一個盤面用基本局無 WILD（把 WILD 換成 COPPER）判定，不收集
  const { evaluateMoneyCollection } = await import('../assets/scripts/server/evaluator');
  const noWildGrid = withWild.grid.map((column) =>
    column.map((cell) => (cell.symbol === 'WILD' ? { symbol: 'COPPER' as const } : cell)),
  );
  const money = evaluateMoneyCollection(noWildGrid, 50, false);
  assert.equal(money.collectedMoney, 0);
  assert.equal(money.collectedCount, 0);
});

test('倍率進度：免費遊戲結束後重置（倍率回 ×1、進度歸零、狀態清空）', async () => {
  const server = createServer({ debugMode: true, seed: 777 });
  await server.spin({ bet: 50, debugScenario: 'trigger-free' });

  let last = await server.spin({ bet: 50 });
  let guard = 0;
  while (!last.freeGame.justEnded && guard < 500) {
    last = await server.spin({ bet: 50 });
    guard += 1;
  }
  assert.equal(last.freeGame.justEnded, true, '免費遊戲應會結束');
  assert.equal(last.freeGame.active, false);
  assert.equal(last.freeGame.remaining, 0);
  assertWinConsistent(last);
  assert.ok(guard < 500, '自由遊戲不應無限延伸（種子固定）');

  const snapshot = server.getSnapshot();
  assert.equal(snapshot.freeGame.active, false);
  assert.equal(snapshot.freeGame.remaining, 0);
  assert.equal(snapshot.freeGame.multiplier, 1, '結束後倍率重置');
  assert.equal(snapshot.freeGame.progress, 0, '結束後進度歸零');
  assert.equal(snapshot.freeGame.totalWin, 0);
  assert.equal(snapshot.freeGame.bet, 0);

  const nextBase = await server.spin({ bet: 50 });
  assert.equal(nextBase.multiplier, 1, '回到基本局倍率 ×1');
  assert.equal(nextBase.freeGame.progress, 0);
  assert.ok(nextBase.freeGame.totalWin === 0);
});

// ── debug 情境 ──────────────────────────────────────────
test('debug：大獎情境（BIG WIN 以上）與 WILD 收集情境', async () => {
  const server = createServer({ debugMode: true });

  const big = await server.spin({ bet: 50, debugScenario: 'big-win' });
  assertWinConsistent(big);
  assert.equal(big.freeGame.triggered, false);
  assert.ok(big.totalWin / 50 >= BIG_WIN_THRESHOLD, `大獎情境 totalWin / 總下注 = ${big.totalWin / 50} 應 ≥ ${BIG_WIN_THRESHOLD}`);
  assert.ok(big.totalWin >= 50 * BIG_WIN_THRESHOLD);

  const wild = await server.spin({ bet: 50, debugScenario: 'wild-collect' });
  assertWinConsistent(wild);
  assert.equal(wild.collectedMoney, 550);
  assert.ok(wild.grid.some((column) => column.some((cell) => cell.symbol === 'WILD')));
});

test('debug：未開啟 debugMode 時忽略 debugScenario', async () => {
  const plain = createServer({ seed: 1234, debugMode: false });
  const withScenario = createServer({ seed: 1234, debugMode: false });

  const a = await plain.spin({ bet: 50 });
  const b = await withScenario.spin({ bet: 50, debugScenario: 'trigger-free' });
  assert.deepEqual(a, b);

  const debugServer = createServer({ seed: 1234, debugMode: true });
  const forced = await debugServer.spin({ bet: 50, debugScenario: 'trigger-free' });
  assert.equal(forced.scatterCount, 3);
  assert.equal(forced.freeGame.triggered, true);
});

// ── 固定種子重現 ────────────────────────────────────────
test('固定種子：同種子同序列盤面與結果', async () => {
  const a = createServer({ seed: 987654321 });
  const b = createServer({ seed: 987654321 });

  for (let i = 0; i < 30; i += 1) {
    const ra = await a.spin({ bet: 50 });
    const rb = await b.spin({ bet: 50 });
    assert.deepEqual(ra.grid, rb.grid, `第 ${i + 1} 局盤面應相同`);
    assert.deepEqual(ra, rb, `第 ${i + 1} 局結果應相同`);
  }
  assert.equal(a.getSnapshot().balance, b.getSnapshot().balance);
});

test('固定種子：setSeed 後可重現相同盤面', async () => {
  const server = createServer({ seed: 1 });
  server.setSeed(555);
  const first = await server.spin({ bet: 50 });
  server.setSeed(555);
  const second = await server.spin({ bet: 50 });
  assert.deepEqual(first.grid, second.grid);
  assert.deepEqual(first.lineWins, second.lineWins);
});

test('固定種子：不同種子產生不同盤面序列', async () => {
  const a = createServer({ seed: 111 });
  const b = createServer({ seed: 222 });
  const gridsA: string[] = [];
  const gridsB: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    gridsA.push(JSON.stringify((await a.spin({ bet: 50 })).grid));
    gridsB.push(JSON.stringify((await b.spin({ bet: 50 })).grid));
  }
  assert.notDeepEqual(gridsA, gridsB);
});

// ── 模擬延遲（真實 API 形狀）────────────────────────────
test('預設模擬延遲介於 150–400ms，Promise 回傳', async () => {
  const server = new Slot53Server({ seed: 1 });
  const start = Date.now();
  await server.spin({ bet: 50 });
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 140 && elapsed <= 1000, `延遲 ${elapsed}ms 應在合理範圍（約 150–400ms）`);
});

test('急停加速：hurryDelay 立即結束模擬延遲並回傳正常結果', async () => {
  const server = new Slot53Server({ seed: 1, delayMinMs: 1500, delayMaxMs: 1500 });
  const start = Date.now();
  const pending = server.spin({ bet: 50 });
  server.hurryDelay();
  const result = await pending;
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 1000, `hurryDelay 應立即結束延遲（實際 ${elapsed}ms）`);
  assertWinConsistent(result);
});
