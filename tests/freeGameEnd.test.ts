// 免費遊戲結束結算卡純邏輯測試：節奏、互動、文案、版面與縮字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FG_END_AMOUNT_FONT,
  FG_END_AMOUNT_MAX_WIDTH,
  FG_END_ROW_GAP,
  FREE_GAME_END_CARD,
  estimateFreeGameEndTextWidth,
  fitFreeGameEndAmountScale,
  formatSettlementAmount,
  freeGameEndStatsText,
  freeGameEndTimings,
  layoutFreeGameEndRows,
  settlementCountUpText,
} from '../assets/scripts/common/freeGameEnd';
import {
  FG_AUTO_CLOSE_FALLBACK_MS,
  FreeGameIntroController,
  fgActionGuardUntil,
  fgSkipButtonSortingOrder,
  hideRoundWinForIntro,
  restoreRoundWinFromIntro,
} from '../assets/scripts/common/freeGameIntro';
import { countUpIntegerValue, formatAmount, formatIntegerAmount } from '../assets/scripts/common/format';
import { SPEED_PROFILES } from '../assets/scripts/common/speedTiers';
import type { SpeedTier } from '../assets/scripts/common/speedTiers';

function startEnd(tier: SpeedTier = 0, autoClose = false): FreeGameIntroController {
  const ctrl = new FreeGameIntroController();
  ctrl.start(freeGameEndTimings(SPEED_PROFILES[tier], tier, autoClose));
  return ctrl;
}

test('結算節奏：入場 >=180ms、退場淡出 300/220/150、無金點故退出總長=淡出', () => {
  const expected = [
    { enter: 450, fade: 300 },
    { enter: 300, fade: 220 },
    { enter: 180, fade: 150 },
  ];
  ([0, 1, 2] as SpeedTier[]).forEach((tier, i) => {
    const t = freeGameEndTimings(SPEED_PROFILES[tier], tier, false);
    assert.equal(t.enterMs, expected[i].enter);
    assert.equal(t.exitFadeMs, expected[i].fade);
    assert.equal(t.exitTotalMs, expected[i].fade, '結算無金點飛行，退場只等淡出');
    assert.equal(t.dotFlyMs, 0);
    assert.ok(t.enterMs >= 180 && t.exitFadeMs > 0);
  });
  const floored = freeGameEndTimings({ freeGameIntroEnterMs: 20, freeGameIntroExitMs: 50 }, 2, false);
  assert.equal(floored.enterMs, 180);
  assert.ok(floored.exitFadeMs > 0);
});

test('自動關閉沿用 triggerBannerMs，缺值退回 1200/900/600ms，自落定待機起算', () => {
  for (const tier of [0, 1, 2] as const) {
    const t = freeGameEndTimings(SPEED_PROFILES[tier], tier, true);
    assert.equal(t.autoCloseMs, SPEED_PROFILES[tier].triggerBannerMs);
    assert.equal(freeGameEndTimings(null, tier, true).autoCloseMs, FG_AUTO_CLOSE_FALLBACK_MS[tier]);
  }
  const ctrl = startEnd(0, true);
  const enterMs = ctrl.currentTimings.enterMs;
  ctrl.tick(enterMs * 0.5);
  assert.equal(ctrl.phase, 'enter', '入場期間不計自動關閉');
  ctrl.tick(enterMs * 0.5);
  assert.equal(ctrl.phase, 'idle');
  ctrl.tick(ctrl.currentTimings.autoCloseMs - 10);
  assert.equal(ctrl.phase, 'idle');
  assert.equal(ctrl.tick(20), 'exit');
  assert.equal(ctrl.phase, 'exit');
});

test('入場／count-up 中點擊只跳最終值落定待機，同幀不得穿透退場；下一幀才可退場', () => {
  const ctrl = startEnd();
  assert.equal(ctrl.phase, 'enter');
  assert.equal(ctrl.press(), 'idle');
  assert.equal(ctrl.phase, 'idle');
  // 同幀第二次（模擬 click + keydown + skip 同幀）不得直接退場
  assert.equal(ctrl.press(), 'none');
  assert.equal(ctrl.press(), 'none');
  assert.equal(ctrl.phase, 'idle');
  ctrl.tick(16);
  assert.equal(ctrl.press(), 'exit');
  assert.equal(ctrl.phase, 'exit');
});

test('待機同入口只觸發一次；退場中忽略點擊；手動退出清自動計時器', () => {
  const ctrl = startEnd(0, true);
  ctrl.tick(ctrl.currentTimings.enterMs);
  assert.equal(ctrl.phase, 'idle');
  assert.equal(ctrl.press(), 'exit');
  assert.equal(ctrl.autoRemaining, 0);
  assert.equal(ctrl.press(), 'none');
  ctrl.tick(16);
  assert.equal(ctrl.press(), 'none');
  assert.equal(ctrl.phase, 'exit');
  const total = ctrl.currentTimings.exitTotalMs;
  // 前面已 tick 16ms，剩餘未達總時長前仍維持 exit
  ctrl.tick(total - 16 - 5);
  assert.equal(ctrl.phase, 'exit');
  assert.equal(ctrl.tick(10), 'done');
  assert.equal(ctrl.phase, 'off');
  assert.equal(ctrl.elapsedMs, 0);
});

test('統計列文案：兩欄位皆有才顯示，0 可顯示；缺任一／非法值整列隱藏', () => {
  assert.equal(freeGameEndStatsText(15, 10), '共15次旋轉｜最高×10');
  assert.equal(freeGameEndStatsText(0, 0), '共0次旋轉｜最高×0');
  assert.equal(freeGameEndStatsText(1000, 2), '共1000次旋轉｜最高×2');
  assert.equal(freeGameEndStatsText(undefined, 10), null);
  assert.equal(freeGameEndStatsText(15, undefined), null);
  assert.equal(freeGameEndStatsText(undefined, undefined), null);
  assert.equal(freeGameEndStatsText(null, 10), null);
  assert.equal(freeGameEndStatsText(Number.NaN, 10), null);
  assert.equal(freeGameEndStatsText(15, -1), null);
});

test('總贏分：整數千分位、不加 + 號、0 直接顯示 0、count-up 中間值', () => {
  assert.equal(formatSettlementAmount(0), '0');
  assert.equal(formatSettlementAmount(-10), '0');
  assert.equal(formatSettlementAmount(1_234_567), '1,234,567');
  assert.ok(!formatSettlementAmount(1_234_567).startsWith('+'));
  assert.equal(settlementCountUpText(0, 0.5), '0');
  assert.equal(settlementCountUpText(0, 1), '0');
  assert.equal(settlementCountUpText(1_234_567, 0), '0');
  assert.equal(settlementCountUpText(1_234_567, 0.5), '617,283');
  assert.equal(settlementCountUpText(1_234_567, 1), '1,234,567');
  assert.equal(settlementCountUpText(1_000, 0.999), '999');
});

test('整數金額格式化與 count-up 中間影格：無小數、千分位、最後一幀精確終值', () => {
  assert.equal(formatIntegerAmount(0), '0');
  assert.equal(formatIntegerAmount(1_234_567), '1,234,567');
  assert.equal(formatIntegerAmount(999.6), '1,000');
  assert.equal(formatIntegerAmount(Number.NaN), '0');
  for (const p of [0, 0.01, 0.25, 0.5, 0.999, 1]) {
    const value = countUpIntegerValue(0, 1_234_567, p);
    assert.ok(Number.isInteger(value), `progress=${p} 必須為整數`);
    assert.equal(/\.\d/.test(formatIntegerAmount(value)), false, '整數格式不得出現小數');
  }
  assert.equal(countUpIntegerValue(0, 1_234_567, 0.5), 617_283);
  assert.equal(countUpIntegerValue(0, 1_000, 0.999), 999);
  assert.equal(countUpIntegerValue(0, 1_234_567, 1), 1_234_567, '最後一幀回傳精確終值，不因浮點捨去');
  assert.equal(countUpIntegerValue(123, 1_000, 1), 1_000);
  // 小數能力保留給 MONEY 倍數 0.2／0.5 等非整數顯示
  assert.equal(formatAmount(0.2), '0.2');
  assert.equal(formatAmount(0.5), '0.5');
  assert.equal(formatAmount(1234.5), '1,234.5');
});

test('大金額等比縮字：1,234,567 不需縮小；超寬字串縮至內區可用寬且不溢出', () => {
  assert.equal(FG_END_AMOUNT_FONT, 45);
  assert.equal(FG_END_AMOUNT_MAX_WIDTH, 440);
  assert.equal(estimateFreeGameEndTextWidth('1,234,567', 45).toFixed(1), '203.4');
  assert.equal(fitFreeGameEndAmountScale('1,234,567'), 1);
  const huge = '123,456,789,012,345,678,901,234,567';
  const width = estimateFreeGameEndTextWidth(huge, FG_END_AMOUNT_FONT);
  assert.ok(width > FG_END_AMOUNT_MAX_WIDTH);
  const scale = fitFreeGameEndAmountScale(huge);
  assert.ok(scale > 0 && scale < 1);
  assert.ok(width * scale <= FG_END_AMOUNT_MAX_WIDTH + 1e-6);
  assert.ok(FG_END_AMOUNT_MAX_WIDTH <= FREE_GAME_END_CARD.innerHalfW * 2);
});

test('垂直列版面（無統計列／有統計列）：內區、置中、不重疊、無空洞', () => {
  const hidden = layoutFreeGameEndRows(false);
  assert.deepEqual(
    hidden.map((r) => r.name),
    ['Eyebrow', 'Title', 'AmountNumber', 'HintPill'],
  );
  assert.deepEqual(
    hidden.map((r) => r.y),
    [93, 46, -20, -84],
  );
  const shown = layoutFreeGameEndRows(true);
  assert.deepEqual(
    shown.map((r) => r.name),
    ['Eyebrow', 'Title', 'AmountNumber', 'StatsText', 'HintPill'],
  );
  assert.deepEqual(
    shown.map((r) => r.y),
    [113, 66, 0, -57, -104],
  );
  for (const layout of [hidden, shown]) {
    // 水平置中
    for (const row of layout) {
      assert.equal(row.x, 0);
      assert.ok(Math.abs(row.x) <= 2);
      // 內區（扣金邊飾角 ±240×±150）
      assert.ok(row.w / 2 <= FREE_GAME_END_CARD.innerHalfW);
      assert.ok(row.y - row.h / 2 >= -FREE_GAME_END_CARD.innerHalfH);
      assert.ok(row.y + row.h / 2 <= FREE_GAME_END_CARD.innerHalfH);
    }
    // 逐對不重疊（固定間距 18）
    for (let i = 0; i < layout.length - 1; i += 1) {
      const cur = layout[i];
      const next = layout[i + 1];
      assert.equal(cur.y - cur.h / 2 - (next.y + next.h / 2), FG_END_ROW_GAP);
      assert.ok(cur.y > next.y);
    }
    // 整組垂直置中（上緣 + 下緣 = 0，不留空洞）
    const top = layout[0].y + layout[0].h / 2;
    const bottom = layout[layout.length - 1].y - layout[layout.length - 1].h / 2;
    assert.ok(Math.abs(top + bottom) <= 0.001);
    // 1,234,567 在金額列可視寬內
    const amountRow = layout.find((r) => r.name === 'AmountNumber');
    assert.ok(estimateFreeGameEndTextWidth('1,234,567', FG_END_AMOUNT_FONT) <= amountRow.w);
  }
});

test('退出復原：本局贏分與跳過鈕層級恢復原值；ACTION_GUARD 僅退出交接', () => {
  const winState = hideRoundWinForIntro(true);
  assert.equal(restoreRoundWinFromIntro(winState), true);
  assert.equal(restoreRoundWinFromIntro(hideRoundWinForIntro(false)), false);
  assert.equal(fgSkipButtonSortingOrder(true, 120) > 450, true);
  assert.equal(fgSkipButtonSortingOrder(false, 120), 120);
  assert.equal(fgSkipButtonSortingOrder(false, 300), 300);
  const now = 500_000;
  assert.equal(fgActionGuardUntil(now), now + 300);
});
