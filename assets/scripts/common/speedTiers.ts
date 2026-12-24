// 加速檔位參數集中表（純資料，不依賴 cc）：一般／快／急速三段
// 行為對照 sample：三段速、每轉開始鎖定（轉動中切換下一轉生效，免費遊戲逐局鎖定）、
// 快／急速錯開歸零且各演出時長縮短（不自動跳過演出）。

export const SPEED_TIER_COUNT = 3;

/** 0＝一般、1＝快、2＝急速 */
export type SpeedTier = 0 | 1 | 2;

export const SPEED_TIER_LABELS = ['一般', '快', '急速'] as const;

export interface SpeedProfile {
  /** 轉輪捲動速度（px/s） */
  reelSpinSpeed: number;
  /** 五欄起轉逐欄錯開（毫秒；0＝同時起轉） */
  startStaggerMs: number;
  /** 五欄停輪逐欄錯開（毫秒；0＝同時停輪） */
  stopStaggerMs: number;
  /** 最短轉動時間（毫秒，自按下起算） */
  minSpinMs: number;
  /** 單欄停輪動畫（毫秒） */
  stopAnimMs: number;
  /** Scatter 期待欄停輪總延長（含減速段；毫秒） */
  anticipationMs: number;
  /** Scatter 期待落空熄框後到接棒的空檔（毫秒） */
  anticipationGapMs: number;
  /** 逐線輪播每線跑分（毫秒） */
  lineWinCountMs: number;
  /** 逐線輪播線間停頓（毫秒） */
  lineWinGapMs: number;
  /** 星幣飛行與逐顆錯開（毫秒） */
  moneyFlyMs: number;
  moneyStaggerMs: number;
  /** Scatter 中獎跑分（毫秒） */
  scatterCountMs: number;
  /** BIG／MEGA WIN 跑分與停留（毫秒） */
  bigWinCountMs: number;
  bigWinHoldMs: number;
  /** 免費局間隔（毫秒） */
  freeGameGapMs: number;
  /** 自動模式：單局演出完全結束後到下一局開始的間隔（毫秒） */
  autoNextSpinGapMs: number;
  /** 免費遊戲觸發／結算橫幅停留（毫秒）；報獎宣告卡自動關閉沿用 triggerBannerMs */
  triggerBannerMs: number;
  endBannerMs: number;
  /** 免費遊戲報獎宣告卡：入場時長（毫秒，下限 180） */
  freeGameIntroEnterMs: number;
  /** 報獎宣告卡退場淡出（毫秒） */
  freeGameIntroExitMs: number;
  /** 報獎退場金點飛行（毫秒，下限 200） */
  freeGameGoldDotMs: number;
  /** 再觸發輕量橫幅總時長（毫秒，含淡入淡出） */
  freeGameRetriggerMs: number;
  /** 提示訊息停留（毫秒） */
  toastMs: number;
}

/**
 * 三段速度設定。
 * - 一般：既有基準時序；起轉／停輪錯開 150ms。
 * - 快／急速：錯開歸零（五欄同時起停）；輪帶加速；最短轉動依 sample 比例縮短
 *   （500/380/220 → 本作 700/530/310）；停輪動畫依 sample 三段 endDuration 比例縮短；
 *   其餘演出與等待依整體播放倍率 [1, 2, 3] 縮短、不跳過（期待欄停輪總延長與空檔由
 *   最終版規格固定為 900/500/200 與 150/90/40）；免費局間隔對齊 sample fgDelay [500, 300, 150]。
 */
export const SPEED_PROFILES: readonly SpeedProfile[] = [
  {
    reelSpinSpeed: 1600,
    startStaggerMs: 150,
    stopStaggerMs: 150,
    minSpinMs: 700,
    stopAnimMs: 300,
    anticipationMs: 900,
    anticipationGapMs: 150,
    lineWinCountMs: 600,
    lineWinGapMs: 80,
    moneyFlyMs: 260,
    moneyStaggerMs: 90,
    scatterCountMs: 450,
    bigWinCountMs: 1200,
    bigWinHoldMs: 800,
    freeGameGapMs: 500,
    autoNextSpinGapMs: 700,
    triggerBannerMs: 1500,
    endBannerMs: 1800,
    freeGameIntroEnterMs: 450,
    freeGameIntroExitMs: 300,
    freeGameGoldDotMs: 450,
    freeGameRetriggerMs: 900,
    toastMs: 1400,
  },
  {
    reelSpinSpeed: 2400,
    startStaggerMs: 0,
    stopStaggerMs: 0,
    minSpinMs: 530,
    stopAnimMs: 220,
    anticipationMs: 500,
    anticipationGapMs: 90,
    lineWinCountMs: 300,
    lineWinGapMs: 40,
    moneyFlyMs: 130,
    moneyStaggerMs: 45,
    scatterCountMs: 225,
    bigWinCountMs: 600,
    bigWinHoldMs: 400,
    freeGameGapMs: 300,
    autoNextSpinGapMs: 450,
    triggerBannerMs: 750,
    endBannerMs: 900,
    freeGameIntroEnterMs: 300,
    freeGameIntroExitMs: 220,
    freeGameGoldDotMs: 350,
    freeGameRetriggerMs: 650,
    toastMs: 700,
  },
  {
    reelSpinSpeed: 3600,
    startStaggerMs: 0,
    stopStaggerMs: 0,
    minSpinMs: 310,
    stopAnimMs: 100,
    anticipationMs: 200,
    anticipationGapMs: 40,
    lineWinCountMs: 200,
    lineWinGapMs: 27,
    moneyFlyMs: 87,
    moneyStaggerMs: 30,
    scatterCountMs: 150,
    bigWinCountMs: 400,
    bigWinHoldMs: 267,
    freeGameGapMs: 150,
    autoNextSpinGapMs: 250,
    triggerBannerMs: 500,
    endBannerMs: 600,
    freeGameIntroEnterMs: 180,
    freeGameIntroExitMs: 150,
    freeGameGoldDotMs: 250,
    freeGameRetriggerMs: 450,
    toastMs: 500,
  },
];

/** 把儲存值或外部輸入正規化為合法檔位（不合法回到一般） */
export function normalizeSpeedTier(value: unknown): SpeedTier {
  const n = typeof value === 'number' ? value : Number(value);
  if (n === 1) {
    return 1;
  }
  if (n === 2) {
    return 2;
  }
  return 0;
}

/** 切換下一段（一般 → 快 → 急速 → 一般） */
export function nextSpeedTier(tier: SpeedTier): SpeedTier {
  return normalizeSpeedTier((tier + 1) % SPEED_TIER_COUNT);
}
