// 加速三段（一般／快／急速）參數表與切換測試
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nextSpeedTier,
  normalizeSpeedTier,
  SPEED_PROFILES,
  SPEED_TIER_COUNT,
  SPEED_TIER_LABELS,
} from '../assets/scripts/common/speedTiers';

test('加速三段參數：快／急速錯開歸零、各階段時長遞減且保持 >0（不跳過）', () => {
  assert.equal(SPEED_TIER_COUNT, 3);
  assert.equal(SPEED_PROFILES.length, 3);
  assert.deepEqual([...SPEED_TIER_LABELS], ['一般', '快', '急速']);

  const [normal, fast, turbo] = SPEED_PROFILES;
  // 起轉／停輪錯開：只有一般 > 0，快與急速同時起停
  assert.ok(normal.startStaggerMs > 0);
  assert.equal(fast.startStaggerMs, 0);
  assert.equal(turbo.startStaggerMs, 0);
  assert.ok(normal.stopStaggerMs > 0);
  assert.equal(fast.stopStaggerMs, 0);
  assert.equal(turbo.stopStaggerMs, 0);

  // 輪帶速度遞增
  assert.ok(normal.reelSpinSpeed < fast.reelSpinSpeed);
  assert.ok(fast.reelSpinSpeed < turbo.reelSpinSpeed);

  // 最短轉動與停輪動畫依 sample 比例遞減
  assert.deepEqual(SPEED_PROFILES.map((p) => p.minSpinMs), [700, 530, 310]);
  assert.deepEqual(SPEED_PROFILES.map((p) => p.stopAnimMs), [300, 220, 100]);
  // 急停：短時收尾遞減；逐欄錯開僅一般速度保留
  assert.deepEqual(SPEED_PROFILES.map((p) => p.quickStopMs), [120, 100, 80]);
  assert.deepEqual(SPEED_PROFILES.map((p) => p.quickStopStaggerMs), [35, 0, 0]);
  // Scatter 期待：期待欄停輪總延長（含減速段）與落空空檔依三段表遞減
  assert.deepEqual(SPEED_PROFILES.map((p) => p.anticipationMs), [900, 500, 200]);
  assert.deepEqual(SPEED_PROFILES.map((p) => p.anticipationGapMs), [150, 90, 40]);
  // 免費局間隔對齊 sample fgDelay 三段表
  assert.deepEqual(SPEED_PROFILES.map((p) => p.freeGameGapMs), [500, 300, 150]);
  // 自動模式下一局間隔依速度檔位遞減
  assert.deepEqual(SPEED_PROFILES.map((p) => p.autoNextSpinGapMs), [700, 450, 250]);

  // 其餘演出與橫幅：三段都維持 >0 且遞減，不自動跳過
  const timedKeys = [
    'minSpinMs',
    'stopAnimMs',
    'quickStopMs',
    'anticipationMs',
    'anticipationGapMs',
    'lineWinCountMs',
    'lineWinGapMs',
    'moneyFlyMs',
    'moneyStaggerMs',
    'scatterCountMs',
    'bigWinCountMs',
    'bigWinHoldMs',
    'freeGameGapMs',
    'autoNextSpinGapMs',
    'triggerBannerMs',
    'endBannerMs',
    'toastMs',
  ] as const;
  for (const key of timedKeys) {
    assert.ok(normal[key] > fast[key], `${key} 快應短於一般`);
    assert.ok(fast[key] > turbo[key], `${key} 急速應短於快`);
    assert.ok(turbo[key] > 0, `${key} 急速仍需 >0（不跳過）`);
  }
});

test('加速檔位切換：一般→快→急速→一般，儲存值正規化', () => {
  assert.equal(nextSpeedTier(0), 1);
  assert.equal(nextSpeedTier(1), 2);
  assert.equal(nextSpeedTier(2), 0);
  assert.equal(normalizeSpeedTier('0'), 0);
  assert.equal(normalizeSpeedTier('1'), 1);
  assert.equal(normalizeSpeedTier('2'), 2);
  assert.equal(normalizeSpeedTier('9'), 0);
  assert.equal(normalizeSpeedTier(null), 0);
  assert.equal(normalizeSpeedTier(undefined), 0);
});
