// UI 更新時機（防劇透）純邏輯測試：狀態層即時寫入、UI 顯示層依時機更新
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Slot53DisplayModel,
  UI_PROGRESS_FULL_HOLD_MS,
  UI_PROGRESS_ZERO_MS,
} from '../assets/scripts/common/slot53Display';
import type { SpinResponseInput } from '../assets/scripts/common/slot53Display';

function triggerInput(remaining: number, overrides: Partial<SpinResponseInput> = {}): SpinResponseInput {
  return {
    isFreeSpin: false,
    balanceAfter: 950,
    totalWin: 0,
    multiplier: 1,
    freeGame: {
      active: true,
      remaining,
      totalWin: 0,
      progress: 0,
      triggered: true,
      retriggered: false,
      justEnded: false,
    },
    snapshotMultiplier: 1,
    ...overrides,
  };
}

function freeInput(overrides: Partial<SpinResponseInput> = {}): SpinResponseInput {
  return {
    isFreeSpin: true,
    balanceAfter: 950,
    totalWin: 0,
    multiplier: 1,
    freeGame: {
      active: true,
      remaining: 8,
      totalWin: 0,
      progress: 0,
      triggered: false,
      retriggered: false,
      justEnded: false,
    },
    snapshotMultiplier: 1,
    ...overrides,
  };
}

function setupTriggered(initialSpins = 8): Slot53DisplayModel {
  const model = new Slot53DisplayModel(1000);
  model.beginBaseSpin(50);
  model.onResponse(triggerInput(initialSpins));
  model.onTriggerPanelShown();
  model.onGoldDotArrived();
  return model;
}

test('回應到達不改任何劇透欄位（餘額／贏分／本局贏分／剩餘／倍率／進度／累積）', () => {
  const model = new Slot53DisplayModel(1000);
  model.beginBaseSpin(50);
  const beforeBase = model.shown;
  assert.equal(beforeBase.balance, 950);
  assert.equal(beforeBase.win, 0);
  assert.equal(beforeBase.roundWin, 0);
  model.onResponse(triggerInput(8, { balanceAfter: 880 }));
  assert.deepEqual(model.shown, beforeBase, '基本局回應到達不得更新 UI 欄位');
  assert.equal(model.state.balanceAfter, 880, '狀態層需即時寫入');
  assert.equal(model.state.freeRemaining, 8);
  assert.equal(model.state.triggered, true);

  model.onTriggerPanelShown();
  model.onGoldDotArrived();
  model.beginFreeSpin();
  model.setSpinWinDisplayed(12);
  model.setRoundWinShown(12);
  const beforeFree = model.shown;
  assert.equal(beforeFree.remaining, 7);
  model.onResponse(
    freeInput({
      balanceAfter: 900,
      totalWin: 30,
      freeGame: {
        active: true,
        remaining: 6,
        totalWin: 30,
        progress: 1,
        triggered: false,
        retriggered: false,
        justEnded: false,
      },
    }),
  );
  assert.deepEqual(model.shown, beforeFree, '免費局回應到達不得更新 UI 欄位');
  assert.equal(model.state.balanceAfter, 900);
  assert.equal(model.state.freeRemaining, 6);
  assert.equal(model.state.freeProgress, 1);
  assert.equal(model.state.freeTotalWin, 30);
});

test('金點抵達前不顯示初次觸發剩餘次數：報獎待機面板顯示 0', () => {
  const model = new Slot53DisplayModel(1000);
  model.beginBaseSpin(50);
  model.onResponse(triggerInput(8));
  assert.equal(model.shown.panelVisible, false);
  model.onTriggerPanelShown();
  assert.equal(model.shown.panelVisible, true);
  assert.equal(model.shown.remaining, 0);
  assert.equal(model.shown.multiplier, 1);
  assert.equal(model.shown.progress, 0);
  assert.equal(model.shown.totalWin, 0);
  assert.equal(model.tick(5000), false);
  assert.equal(model.shown.remaining, 0, '金點未抵達前剩餘次數保持 0');
  assert.equal(model.onGoldDotArrived(), true);
  assert.equal(model.shown.remaining, 8);
  assert.equal(model.onGoldDotArrived(), false, '舊金點 callback 重複觸發不得覆蓋');
  assert.equal(model.shown.remaining, 8);

  // 中斷／跳過會取消舊金點 callback；新的報獎卡重新掛上後才可揭曉
  const model2 = new Slot53DisplayModel(1000);
  model2.beginBaseSpin(50);
  model2.onResponse(triggerInput(6));
  model2.onTriggerPanelShown();
  model2.flushFinalForSkip();
  assert.equal(model2.onGoldDotArrived(), false, '被取消的舊金點 callback 不得揭曉剩餘次數');
  assert.equal(model2.shown.remaining, 0);
  model2.onTriggerPanelShown();
  assert.equal(model2.onGoldDotArrived(), true);
  assert.equal(model2.shown.remaining, 6);
});

test('再觸發 1→0→+N：起轉先 -1，+N 橫幅出現才加，且 N 為本次新增次數', () => {
  const model = new Slot53DisplayModel(1000);
  model.beginBaseSpin(50);
  model.onResponse(triggerInput(1));
  model.onTriggerPanelShown();
  model.onGoldDotArrived();
  assert.equal(model.shown.remaining, 1);

  model.beginFreeSpin();
  assert.equal(model.shown.remaining, 0, '起轉剩餘次數 -1');
  model.onResponse(
    freeInput({
      totalWin: 100,
      freeGame: {
        active: true,
        remaining: 8,
        totalWin: 100,
        progress: 0,
        triggered: false,
        retriggered: true,
        justEnded: false,
      },
    }),
  );
  assert.equal(model.shown.remaining, 0, '回應到達不得先加 +N');
  assert.equal(model.retriggerAdded, 8);
  assert.equal(model.onRetriggerBannerShown(), true);
  assert.equal(model.shown.remaining, 8, '+N 橫幅出現才加');
  assert.equal(model.onRetriggerBannerShown(), false, '舊再觸發 callback 不得重複加');
  assert.equal(model.shown.remaining, 8);

  // 舊剩餘 > 1 時 N 仍是實際新增數量（不是後端總剩餘）
  const model2 = new Slot53DisplayModel(1000);
  model2.beginBaseSpin(50);
  model2.onResponse(triggerInput(5));
  model2.onTriggerPanelShown();
  model2.onGoldDotArrived();
  model2.beginFreeSpin();
  assert.equal(model2.shown.remaining, 4);
  model2.onResponse(
    freeInput({
      freeGame: {
        active: true,
        remaining: 12,
        totalWin: 80,
        progress: 0,
        triggered: false,
        retriggered: true,
        justEnded: false,
      },
    }),
  );
  assert.equal(model2.retriggerAdded, 8);
  model2.onRetriggerBannerShown();
  assert.equal(model2.shown.remaining, 12);
});

test('星幣抵達才加進度：跨門檻演滿格→歸零→餘數，倍率於派彩演出結束後才更新', () => {
  const model = setupTriggered(8);
  model.beginFreeSpin();
  model.onResponse(
    freeInput({
      totalWin: 60,
      freeGame: {
        active: true,
        remaining: 7,
        totalWin: 60,
        progress: 2,
        triggered: false,
        retriggered: false,
        justEnded: false,
      },
      snapshotMultiplier: 2,
    }),
  );
  assert.equal(model.shown.progress, 0, '回應到達不得先改進度');

  for (let i = 1; i <= 5; i += 1) {
    assert.equal(model.onMoneyCoinArrived(), true);
    assert.equal(model.shown.progress, i);
  }
  assert.equal(model.onMoneyCoinArrived(), true, '第 6 顆抵達顯示滿格');
  assert.equal(model.shown.progress, 6);
  assert.equal(model.shown.multiplier, 1, '倍率尚未到派彩演出結束仍顯示舊值');
  // 第 7、8 顆在滿格停留期間抵達 → 先排隊
  assert.equal(model.onMoneyCoinArrived(), false);
  assert.equal(model.onMoneyCoinArrived(), false);
  assert.equal(model.shown.progress, 6);

  // 滿格停留結束 → 歸零（此時尚未到餘數）
  assert.equal(model.tick(UI_PROGRESS_FULL_HOLD_MS), true);
  assert.equal(model.shown.progress, 0, '滿格後需先歸零');
  assert.equal(model.shown.multiplier, 1);
  // 歸零停留結束 → 餘數 2
  assert.equal(model.tick(UI_PROGRESS_ZERO_MS), true);
  assert.equal(model.shown.progress, 2, '歸零後才顯示餘數');
  assert.equal(model.shown.multiplier, 1, '派彩演出未結束前倍率不更新');

  // 本局派彩演出結束 → 面板倍率更新為下一局 ×2
  model.applyPayoutEnd();
  assert.equal(model.shown.multiplier, 2);
  assert.equal(model.shown.totalWin, 60);
});

test('倍率升級需等進度動畫收斂：滿格期間派彩演出已結束，仍待滿格→歸零後才換倍率', () => {
  const model = setupTriggered(8);
  model.beginFreeSpin();
  model.onResponse(
    freeInput({
      totalWin: 36,
      freeGame: {
        active: true,
        remaining: 7,
        totalWin: 36,
        progress: 0,
        triggered: false,
        retriggered: false,
        justEnded: false,
      },
      snapshotMultiplier: 2,
    }),
  );
  for (let i = 0; i < 6; i += 1) {
    model.onMoneyCoinArrived();
  }
  assert.equal(model.shown.progress, 6);
  model.applyPayoutEnd();
  assert.equal(model.shown.multiplier, 1, '滿格動畫未完成前不先更新倍率');
  model.tick(UI_PROGRESS_FULL_HOLD_MS);
  assert.equal(model.shown.progress, 0);
  assert.equal(model.shown.multiplier, 2, '本局派彩演出已結束且進度收斂後更新倍率');
});

test('×10 封頂：進度停 6/6 滿條不再增加', () => {
  // 初始 ×1；每局 6 顆星幣升級一次，直到 ×10
  const model = setupTriggered(100);
  model.beginFreeSpin();
  for (let spin = 1; spin <= 9; spin += 1) {
    if (spin > 1) {
      model.beginFreeSpin();
    }
    model.onResponse(
      freeInput({
        multiplier: spin,
        snapshotMultiplier: spin + 1,
        freeGame: {
          active: true,
          remaining: 100 - spin,
          totalWin: spin * 6,
          progress: 0,
          triggered: false,
          retriggered: false,
          justEnded: false,
        },
      }),
    );
    for (let i = 0; i < 6; i += 1) {
      model.onMoneyCoinArrived();
    }
    assert.equal(model.shown.progress, 6);
    assert.equal(model.shown.multiplier, spin, `×${spin} 局演出中仍顯示本局倍率`);
    if (spin < 9) {
      model.applyPayoutEnd();
      model.tick(UI_PROGRESS_FULL_HOLD_MS);
      assert.equal(model.shown.progress, 0);
      assert.equal(model.shown.multiplier, spin + 1);
    } else {
      // 9→10：封頂停在 6/6，不歸零；派彩演出結束後更新為 ×10
      assert.equal(model.tick(UI_PROGRESS_FULL_HOLD_MS), false);
      assert.equal(model.shown.progress, 6);
      model.applyPayoutEnd();
      assert.equal(model.shown.multiplier, 10);
      assert.equal(model.shown.progress, 6);
    }
  }
  // 已 ×10：新一局再收星幣仍固定在 6/6，不再增加
  model.beginFreeSpin();
  model.onResponse(
    freeInput({
      multiplier: 10,
      snapshotMultiplier: 10,
      freeGame: {
        active: true,
        remaining: 80,
        totalWin: 600,
        progress: 5,
        triggered: false,
        retriggered: false,
        justEnded: false,
      },
    }),
  );
  assert.equal(model.shown.multiplier, 10);
  assert.equal(model.shown.progress, 6);
  for (let i = 0; i < 4; i += 1) {
    model.onMoneyCoinArrived();
  }
  assert.equal(model.shown.progress, 6);
  model.applyPayoutEnd();
  assert.equal(model.shown.progress, 6);
  assert.equal(model.tick(5000), false);
  assert.equal(model.shown.progress, 6);
});

test('結算卡退出只清右側免費面板，頂列贏分／本局贏分保留', () => {
  const model = setupTriggered(8);
  model.beginFreeSpin();
  model.onResponse(
    freeInput({
      totalWin: 240,
      multiplier: 2,
      snapshotMultiplier: 1,
      balanceAfter: 1250,
      freeGame: {
        active: false,
        remaining: 0,
        totalWin: 240,
        progress: 3,
        triggered: false,
        retriggered: false,
        justEnded: true,
      },
    }),
  );
  model.setSpinWinDisplayed(240);
  model.setRoundWinShown(240);
  model.applyPayoutEnd();
  model.applyBalance(1250);
  assert.equal(model.shown.panelVisible, true);
  assert.equal(model.shown.win, 240);
  assert.equal(model.shown.roundWin, 240);
  assert.equal(model.shown.balance, 1250);
  assert.equal(model.onSettlementExit(), true);
  assert.equal(model.shown.panelVisible, false);
  assert.equal(model.getPanelInfo(), null);
  assert.equal(model.shown.remaining, 0);
  assert.equal(model.shown.totalWin, 0);
  assert.equal(model.shown.win, 240, '頂列贏分保留');
  assert.equal(model.shown.roundWin, 240, '本局贏分保留');
  assert.equal(model.shown.balance, 1250);
  // 下次起轉才歸零
  model.beginBaseSpin(50);
  assert.equal(model.shown.win, 0);
  assert.equal(model.shown.roundWin, 0);
  assert.equal(model.shown.balance, 1200);
});

test('跳過／中斷一次同步最終值並取消舊 callback，舊 callback 不得再覆蓋', () => {
  const model = new Slot53DisplayModel(1000);
  model.beginBaseSpin(50);
  model.onResponse(triggerInput(5));
  model.onTriggerPanelShown();
  model.onGoldDotArrived();
  model.beginFreeSpin();
  model.onResponse(
    freeInput({
      totalWin: 100,
      freeGame: {
        active: true,
        remaining: 12,
        totalWin: 200,
        progress: 2,
        triggered: false,
        retriggered: true,
        justEnded: false,
      },
      snapshotMultiplier: 2,
      balanceAfter: 900,
    }),
  );
  model.onMoneyCoinArrived();
  model.setSpinWinDisplayed(40);
  assert.equal(model.shown.roundWin, 0);
  const balanceBeforeSkip = model.shown.balance;

  model.flushFinalForSkip();
  const finalShown = model.shown;
  assert.equal(finalShown.win, 100);
  assert.equal(finalShown.roundWin, 100);
  assert.equal(finalShown.remaining, 12, '跳過一次同步含再觸發 +N 的最終次數');
  assert.equal(finalShown.multiplier, 2);
  assert.equal(finalShown.progress, 2);
  assert.equal(finalShown.totalWin, 200);
  assert.equal(finalShown.balance, balanceBeforeSkip, '餘額入帳仍沿用既有口徑');

  // 舊的星幣、再觸發 +N、count-up、金點 callback 之後才回來皆 no-op
  assert.equal(model.onMoneyCoinArrived(), false);
  assert.equal(model.onRetriggerBannerShown(), false);
  assert.equal(model.setSpinWinDisplayed(10), false);
  assert.equal(model.tick(10000), false);
  assert.equal(model.onGoldDotArrived(), false);
  assert.deepEqual(model.shown, finalShown, '舊 callback 不得覆蓋最終值');

  // 取消滿格停留 callback：跳過後直接落最終進度，之後 tick 不再改值
  const model2 = setupTriggered(8);
  model2.beginFreeSpin();
  model2.onResponse(
    freeInput({
      totalWin: 36,
      freeGame: {
        active: true,
        remaining: 7,
        totalWin: 36,
        progress: 2,
        triggered: false,
        retriggered: false,
        justEnded: false,
      },
      snapshotMultiplier: 2,
    }),
  );
  for (let i = 0; i < 6; i += 1) {
    model2.onMoneyCoinArrived();
  }
  assert.equal(model2.shown.progress, 6);
  model2.flushFinalForSkip();
  assert.equal(model2.shown.progress, 2);
  assert.equal(model2.shown.multiplier, 2);
  assert.equal(model2.tick(UI_PROGRESS_FULL_HOLD_MS + UI_PROGRESS_ZERO_MS + 1000), false);
  assert.equal(model2.shown.progress, 2);
});
