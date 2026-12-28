// 免費遊戲報獎（宣告卡／再觸發橫幅）純邏輯測試：節奏、互動、文案與層級
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FG_ACTION_GUARD_MS,
  FG_AUTO_CLOSE_FALLBACK_MS,
  FREE_GAME_LAYERS,
  FreeGameIntroController,
  buildFreeGameTrails,
  fgActionGuardUntil,
  fgSkipButtonSortingOrder,
  freeGameIntroTimings,
  freeGamePayoutPillText,
  freeGameRetriggerText,
  hideRoundWinForIntro,
  restoreRoundWinFromIntro,
} from '../assets/scripts/common/freeGameIntro';
import { SPEED_PROFILES } from '../assets/scripts/common/speedTiers';
import type { SpeedTier } from '../assets/scripts/common/speedTiers';

function startDialog(tier: SpeedTier = 0, autoClose = false): FreeGameIntroController {
  const ctrl = new FreeGameIntroController();
  ctrl.start(freeGameIntroTimings(SPEED_PROFILES[tier], tier, autoClose));
  return ctrl;
}

test('節奏表：入場 ≥180ms、退場淡出 300/220/150、金點 ≥200ms、再觸發 900/650/450', () => {
  const tiers: SpeedTier[] = [0, 1, 2];
  const expected = [
    { enter: 450, fade: 300, dot: 450, retrigger: 900 },
    { enter: 300, fade: 220, dot: 350, retrigger: 650 },
    { enter: 180, fade: 150, dot: 250, retrigger: 450 },
  ];
  tiers.forEach((tier, i) => {
    const t = freeGameIntroTimings(SPEED_PROFILES[tier], tier, false);
    assert.equal(t.enterMs, expected[i].enter);
    assert.equal(t.exitFadeMs, expected[i].fade);
    assert.equal(t.dotFlyMs, expected[i].dot);
    assert.equal(t.retriggerMs, expected[i].retrigger);
    assert.equal(t.exitTotalMs, Math.max(t.exitFadeMs, t.dotFlyMs));
    assert.ok(t.enterMs >= 180);
    assert.ok(t.dotFlyMs >= 200);
    assert.equal(t.autoCloseMs, 0);
  });
  // 下限：低於下限的設定被夾住
  const floored = freeGameIntroTimings(
    { freeGameIntroEnterMs: 50, freeGameGoldDotMs: 80, freeGameIntroExitMs: 100, freeGameRetriggerMs: 200 },
    2,
    false,
  );
  assert.equal(floored.enterMs, 180);
  assert.equal(floored.dotFlyMs, 200);
});

test('自動模式沿用既有 triggerBannerMs；缺值退回 1200/900/600ms', () => {
  for (const tier of [0, 1, 2] as const) {
    const t = freeGameIntroTimings(SPEED_PROFILES[tier], tier, true);
    assert.equal(t.autoCloseMs, SPEED_PROFILES[tier].triggerBannerMs);
    const fallback = freeGameIntroTimings({}, tier, true);
    assert.equal(fallback.autoCloseMs, FG_AUTO_CLOSE_FALLBACK_MS[tier]);
  }
  assert.deepEqual([...FG_AUTO_CLOSE_FALLBACK_MS], [1200, 900, 600]);
});

test('入場中點擊／空白只落定待機，不誤退場；同幀第二次觸發被忽略', () => {
  const ctrl = startDialog();
  assert.equal(ctrl.phase, 'enter');
  const ev = ctrl.press();
  assert.equal(ev, 'idle');
  assert.equal(ctrl.phase, 'idle');
  // 同幀（未 tick）再按：防穿透，不得直接退場
  assert.equal(ctrl.press(), 'none');
  assert.equal(ctrl.phase, 'idle');
  // 下一幀起才可點
  ctrl.tick(16);
  assert.equal(ctrl.press(), 'exit');
  assert.equal(ctrl.phase, 'exit');
});

test('待機同入口只觸發一次：同幀兩次 press 只進入退場一次、退場中忽略', () => {
  const ctrl = startDialog();
  ctrl.tick(500); // enter 結束 → idle
  assert.equal(ctrl.phase, 'idle');
  assert.equal(ctrl.press(), 'exit');
  assert.equal(ctrl.press(), 'none');
  ctrl.tick(16);
  assert.equal(ctrl.press(), 'none');
  assert.equal(ctrl.phase, 'exit');
});

test('自動關閉自落定待機起算；手動退場清掉計時器不再重複觸發', () => {
  const ctrl = startDialog(0, true);
  const autoMs = ctrl.currentTimings.autoCloseMs;
  assert.equal(autoMs, SPEED_PROFILES[0].triggerBannerMs);
  // 入場期間不算自動關閉
  ctrl.tick(ctrl.currentTimings.enterMs);
  assert.equal(ctrl.phase, 'idle');
  ctrl.tick(autoMs - 50);
  assert.equal(ctrl.phase, 'idle');
  // 手動退場清計時器
  ctrl.tick(1);
  assert.equal(ctrl.press(), 'exit');
  assert.equal(ctrl.autoRemaining, 0);
  ctrl.tick(5000);
  assert.equal(ctrl.phase, 'off');
  assert.equal(ctrl.tick(5000), 'none');

  // 不手動時，待機 autoMs 後自動退場
  const auto = startDialog(1, true);
  auto.tick(auto.currentTimings.enterMs);
  const ev = auto.tick(auto.currentTimings.autoCloseMs + 1);
  assert.equal(ev, 'exit');
  assert.equal(auto.phase, 'exit');
});

test('退場要等淡出與金點較長者完成才解除，清空狀態', () => {
  const ctrl = startDialog();
  ctrl.tick(ctrl.currentTimings.enterMs);
  ctrl.press();
  const total = ctrl.currentTimings.exitTotalMs;
  assert.equal(total, Math.max(ctrl.currentTimings.exitFadeMs, ctrl.currentTimings.dotFlyMs));
  ctrl.tick(total - 10);
  assert.equal(ctrl.phase, 'exit');
  assert.equal(ctrl.tick(20), 'done');
  assert.equal(ctrl.phase, 'off');
  assert.equal(ctrl.elapsedMs, 0);
});

test('再觸發橫幅：時長 900/650/450ms、期間忽略點擊', () => {
  const expected = [900, 650, 450];
  for (const tier of [0, 1, 2] as const) {
    const ctrl = new FreeGameIntroController();
    const t = freeGameIntroTimings(SPEED_PROFILES[tier], tier, false);
    ctrl.startRetrigger(t.retriggerMs);
    assert.equal(ctrl.phase, 'retrigger');
    assert.equal(t.retriggerMs, expected[tier]);
    assert.equal(ctrl.press(), 'none');
    assert.equal(ctrl.press(), 'none');
    assert.equal(ctrl.phase, 'retrigger');
    ctrl.tick(t.retriggerMs - 1);
    assert.equal(ctrl.phase, 'retrigger');
    assert.equal(ctrl.tick(2), 'retrigger-done');
    assert.equal(ctrl.phase, 'off');
  }
});

test('ACTION_GUARD 只用於退場交接：時間為 now + 300ms', () => {
  const now = 1_000_000;
  assert.equal(fgActionGuardUntil(now), now + FG_ACTION_GUARD_MS);
  assert.equal(FG_ACTION_GUARD_MS, 300);
});

test('跳過鈕層級：提至遮罩上、退場復原原層級', () => {
  assert.ok(fgSkipButtonSortingOrder(true, 120) > FREE_GAME_LAYERS.dim);
  assert.ok(fgSkipButtonSortingOrder(true, 300) > FREE_GAME_LAYERS.dim);
  assert.equal(fgSkipButtonSortingOrder(false, 120), 120);
  assert.equal(fgSkipButtonSortingOrder(false, 300), 300);
});

test('膠囊文字：只讀 scatterWin；0／缺欄位／NaN 隱藏，千分位沿用既有格式', () => {
  assert.equal(freeGamePayoutPillText(0), null);
  assert.equal(freeGamePayoutPillText(undefined), null);
  assert.equal(freeGamePayoutPillText(null), null);
  assert.equal(freeGamePayoutPillText(Number.NaN), null);
  assert.equal(freeGamePayoutPillText(-5), null);
  assert.equal(freeGamePayoutPillText(100), '觸發派彩 +100');
  assert.equal(freeGamePayoutPillText(1234.5), '觸發派彩 +1,234.5');
  assert.equal(freeGamePayoutPillText(1000000), '觸發派彩 +1,000,000');
});

test('再觸發橫幅文字：+N 次免費旋轉', () => {
  assert.equal(freeGameRetriggerText(8), '+8 次免費旋轉');
  assert.equal(freeGameRetriggerText(0), '+0 次免費旋轉');
});

test('報獎隱藏本局贏分：退場原樣恢復（原本隱藏就維持隱藏）', () => {
  const visibleState = hideRoundWinForIntro(true);
  assert.equal(restoreRoundWinFromIntro(visibleState), true);
  const hiddenState = hideRoundWinForIntro(false);
  assert.equal(restoreRoundWinFromIntro(hiddenState), false);
  assert.equal(restoreRoundWinFromIntro(null), null);
});

test('層級：宣告卡 > SCATTER > 暗角；掃光／星塵／金點最上層；星軌在 SCATTER 與卡片之間', () => {
  assert.ok(FREE_GAME_LAYERS.card > FREE_GAME_LAYERS.scatter);
  assert.ok(FREE_GAME_LAYERS.scatter > FREE_GAME_LAYERS.scatterGlow);
  assert.ok(FREE_GAME_LAYERS.scatterGlow > FREE_GAME_LAYERS.dim);
  assert.ok(FREE_GAME_LAYERS.scatter > FREE_GAME_LAYERS.dim);
  assert.ok(FREE_GAME_LAYERS.trail > FREE_GAME_LAYERS.scatter);
  assert.ok(FREE_GAME_LAYERS.disc > FREE_GAME_LAYERS.trail);
  assert.ok(FREE_GAME_LAYERS.card > FREE_GAME_LAYERS.disc);
  assert.ok(FREE_GAME_LAYERS.sweep > FREE_GAME_LAYERS.card);
  assert.ok(FREE_GAME_LAYERS.stardust > FREE_GAME_LAYERS.sweep);
  assert.ok(FREE_GAME_LAYERS.goldDot > FREE_GAME_LAYERS.stardust);
  assert.ok(FREE_GAME_LAYERS.skipButton > FREE_GAME_LAYERS.dim);
});

test('星軌動態生成：3/4/5 顆 SCATTER 各一條，由卡片外緣畫到 SCATTER；卡片內與中央格不畫線', () => {
  const pitch = 158;
  const cols = 5;
  const halfW = 280;
  const halfH = 190;
  const sets: [number, number][][] = [
    [
      [0, 0],
      [2, 1],
      [4, 2],
    ],
    [
      [0, 0],
      [1, 2],
      [2, 1],
      [4, 0],
    ],
    [
      [0, 0],
      [1, 2],
      [2, 1],
      [3, 0],
      [4, 2],
    ],
  ];
  sets.forEach((cells, i) => {
    const trails = buildFreeGameTrails(cells, pitch, cols, halfW, halfH);
    assert.equal(trails.length, i + 3, `${i + 3} 顆 SCATTER 對應 ${i + 3} 條星軌條目`);
    let visibleCount = 0;
    cells.forEach(([col, row], idx) => {
      const cx = (col - (cols - 1) / 2) * pitch;
      const cy = (1 - row) * pitch;
      const dist = Math.hypot(cx, cy);
      const outsideCard = Math.abs(cx) > halfW || Math.abs(cy) > halfH;
      const tr = trails[idx];
      if (!outsideCard) {
        assert.equal(tr.visible, false, '卡片內的命中格不畫線');
        assert.equal(tr.length, 0);
        return;
      }
      visibleCount += 1;
      assert.equal(tr.visible, true);
      assert.ok(tr.length >= 16);
      // 起點貼在卡片外緣（略壓 4px），終點到 SCATTER 中心（卡片外緣到 SCATTER 段清楚可見）
      const boundaryRatio = Math.max(Math.abs(tr.x) / halfW, Math.abs(tr.y) / halfH);
      assert.ok(boundaryRatio > 0.9 && boundaryRatio <= 1, '星軌起點在卡片外緣（不在卡片內）');
      const rad = (tr.angleDeg * Math.PI) / 180;
      const endX = tr.x + Math.cos(rad) * tr.length;
      const endY = tr.y + Math.sin(rad) * tr.length;
      assert.ok(Math.abs(endX - cx) < 0.01 && Math.abs(endY - cy) < 0.01, '星軌終點連到 SCATTER 中心');
      assert.ok(tr.length > 0 && tr.length < dist, '星軌長度不超過卡片外緣到 SCATTER 的距離');
    });
    assert.ok(visibleCount >= 1, '至少邊緣命中格要畫出可見星軌');
  });
  const centerOnly = buildFreeGameTrails([[2, 1]], pitch, cols);
  assert.equal(centerOnly.length, 1);
  assert.equal(centerOnly[0].visible, false);
  assert.equal(centerOnly[0].length, 0);
});
