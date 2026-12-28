// 免費遊戲報獎（宣告卡／再觸發橫幅）純邏輯：節奏、互動、層級與文案（不依賴 cc）
import { formatAmount } from './format';
import type { SpeedProfile, SpeedTier } from './speedTiers';

/** 免費遊戲報獎畫面層級（全數高於一般符號 200 與盤面特效 276，宣告卡高於 SCATTER 高於暗角） */
export const FREE_GAME_LAYERS = {
  dim: 450, // 暗角／深遮罩
  scatterGlow: 459, // 命中 SCATTER 外暈（暗角之上、SCATTER 圖示之下）
  scatter: 460, // 高亮 SCATTER 脈動（圖示）
  scatterLabel: 462,
  trail: 470, // 星軌
  disc: 480, // 星盤
  card: 490, // 宣告卡底板
  cardDetail: 491, // 雙層金邊／飾角／金線
  cardText: 500, // 卡片文字
  sweep: 515, // 掃光條
  stardust: 525, // 星塵
  goldDot: 530, // 飛入金點
  skipButton: 540, // 提至遮罩上的跳過鈕
  retriggerBg: 490,
  retriggerText: 500,
} as const;

/** 入場時長（一般／快／急速；下限 180ms） */
export const FG_ENTER_MS = [450, 300, 180] as const;
export const FG_ENTER_MIN_MS = 180;
/** 退場淡出（300／220／150ms） */
export const FG_EXIT_FADE_MS = [300, 220, 150] as const;
/** 金點飛行（450／350／250ms；下限 200ms） */
export const FG_GOLD_DOT_MS = [450, 350, 250] as const;
export const FG_GOLD_DOT_MIN_MS = 200;
/** 再觸發輕量橫幅總時長（900／650／450ms，含淡入淡出） */
export const FG_RETRIGGER_MS = [900, 650, 450] as const;
/** 自動模式沿用既有 triggerBannerMs；若無則退回 1200／900／600ms */
export const FG_AUTO_CLOSE_FALLBACK_MS = [1200, 900, 600] as const;
/** 退場交接下一轉的輸入防護（毫秒） */
export const FG_ACTION_GUARD_MS = 300;

export interface FreeGameIntroTimings {
  enterMs: number;
  exitFadeMs: number;
  dotFlyMs: number;
  /** 退場總時長：淡出與金點並行，較長者完成才解除狀態 */
  exitTotalMs: number;
  retriggerMs: number;
  /** 自動模式關閉等待（0＝未啟用）；自落定待機起算 */
  autoCloseMs: number;
}

function tierIndex(tier: SpeedTier): 0 | 1 | 2 {
  return tier === 1 ? 1 : tier === 2 ? 2 : 0;
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 依速度檔位換算報獎節奏（入場／退場淡出／金點飛行套下限） */
export function freeGameIntroTimings(
  profile: Partial<SpeedProfile> | null | undefined,
  tier: SpeedTier,
  autoClose: boolean,
): FreeGameIntroTimings {
  const idx = tierIndex(tier);
  const enterMs = Math.max(FG_ENTER_MIN_MS, positiveOr(profile?.freeGameIntroEnterMs, FG_ENTER_MS[idx]));
  const exitFadeMs = positiveOr(profile?.freeGameIntroExitMs, FG_EXIT_FADE_MS[idx]);
  const dotFlyMs = Math.max(FG_GOLD_DOT_MIN_MS, positiveOr(profile?.freeGameGoldDotMs, FG_GOLD_DOT_MS[idx]));
  const retriggerMs = positiveOr(profile?.freeGameRetriggerMs, FG_RETRIGGER_MS[idx]);
  const autoCloseMs = autoClose
    ? positiveOr(profile?.triggerBannerMs, FG_AUTO_CLOSE_FALLBACK_MS[idx])
    : 0;
  return {
    enterMs,
    exitFadeMs,
    dotFlyMs,
    exitTotalMs: Math.max(exitFadeMs, dotFlyMs),
    retriggerMs,
    autoCloseMs,
  };
}

export type FreeGameIntroPhase = 'off' | 'enter' | 'idle' | 'exit' | 'retrigger';
export type FreeGameIntroEvent = 'none' | 'idle' | 'exit' | 'done' | 'retrigger-done';

const DEFAULT_TIMINGS: FreeGameIntroTimings = freeGameIntroTimings(null, 0, false);

/**
 * 報獎互動控制器：
 * - 入場中點擊／空白只略過入場落定待機；待機再點才退場；退場中忽略
 * - 同幀多次觸發只算一次（防同幀穿透）；下一幀起才可再點
 * - 再觸發橫幅期間完全忽略點擊
 */
export class FreeGameIntroController {
  phase: FreeGameIntroPhase = 'off';
  elapsedMs = 0;
  private timings: FreeGameIntroTimings = DEFAULT_TIMINGS;
  private frame = 0;
  private lastPressFrame = -1;
  private autoRemainingMs = 0;

  start(timings: FreeGameIntroTimings): void {
    this.timings = timings;
    this.phase = 'enter';
    this.elapsedMs = 0;
    this.frame = 0;
    this.lastPressFrame = -1;
    this.autoRemainingMs = timings.autoCloseMs;
  }

  startRetrigger(ms: number): void {
    this.timings = { ...DEFAULT_TIMINGS, retriggerMs: Math.max(1, ms) };
    this.phase = 'retrigger';
    this.elapsedMs = 0;
    this.frame = 0;
    this.lastPressFrame = -1;
    this.autoRemainingMs = 0;
  }

  cancel(): void {
    this.phase = 'off';
    this.elapsedMs = 0;
    this.autoRemainingMs = 0;
  }

  get currentTimings(): FreeGameIntroTimings {
    return this.timings;
  }

  get autoRemaining(): number {
    return this.autoRemainingMs;
  }

  isDialogActive(): boolean {
    return this.phase === 'enter' || this.phase === 'idle' || this.phase === 'exit';
  }

  isRetriggerActive(): boolean {
    return this.phase === 'retrigger';
  }

  /** 目前階段進度 0..1 */
  get progress(): number {
    let total = 0;
    if (this.phase === 'enter') {
      total = this.timings.enterMs;
    } else if (this.phase === 'exit') {
      total = this.timings.exitTotalMs;
    } else if (this.phase === 'retrigger') {
      total = this.timings.retriggerMs;
    }
    if (total <= 0) {
      return this.phase === 'idle' ? 1 : 0;
    }
    return Math.max(0, Math.min(1, this.elapsedMs / total));
  }

  tick(dtMs: number): FreeGameIntroEvent {
    this.frame += 1;
    if (this.phase === 'off') {
      return 'none';
    }
    this.elapsedMs += Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
    if (this.phase === 'enter') {
      return this.elapsedMs >= this.timings.enterMs ? this.enterIdle() : 'none';
    }
    if (this.phase === 'idle') {
      if (this.autoRemainingMs > 0) {
        this.autoRemainingMs -= dtMs > 0 ? dtMs : 0;
        if (this.autoRemainingMs <= 0) {
          return this.beginExit();
        }
      }
      return 'none';
    }
    if (this.phase === 'exit') {
      if (this.elapsedMs >= this.timings.exitTotalMs) {
        this.phase = 'off';
        this.elapsedMs = 0;
        return 'done';
      }
      return 'none';
    }
    if (this.elapsedMs >= this.timings.retriggerMs) {
      this.phase = 'off';
      this.elapsedMs = 0;
      return 'retrigger-done';
    }
    return 'none';
  }

  /** 點擊／空白鍵／跳過鈕共同入口（同幀第二次呼叫會忽略） */
  press(): FreeGameIntroEvent {
    if (this.phase === 'off' || this.phase === 'exit' || this.phase === 'retrigger') {
      return 'none';
    }
    if (this.lastPressFrame === this.frame) {
      return 'none';
    }
    this.lastPressFrame = this.frame;
    if (this.phase === 'enter') {
      this.elapsedMs = this.timings.enterMs;
      return this.enterIdle();
    }
    return this.beginExit();
  }

  private enterIdle(): FreeGameIntroEvent {
    this.phase = 'idle';
    this.elapsedMs = 0;
    return 'idle';
  }

  private beginExit(): FreeGameIntroEvent {
    this.phase = 'exit';
    this.elapsedMs = 0;
    this.autoRemainingMs = 0;
    return 'exit';
  }
}

/** 觸發派彩膠囊文字：只採用後端 scatterWin（純 SCATTER 派彩），0／缺欄位回 null 隱藏 */
export function freeGamePayoutPillText(scatterWin: unknown): string | null {
  if (typeof scatterWin !== 'number' || !Number.isFinite(scatterWin) || scatterWin <= 0) {
    return null;
  }
  return `觸發派彩 +${formatAmount(scatterWin)}`;
}

/** 再觸發輕量橫幅文字 */
export function freeGameRetriggerText(remaining: number): string {
  const n = Number.isFinite(remaining) ? Math.max(0, Math.floor(remaining)) : 0;
  return `+${n} 次免費旋轉`;
}

/** 退場交接下一轉的輸入防護時間 */
export function fgActionGuardUntil(nowMs: number): number {
  return nowMs + FG_ACTION_GUARD_MS;
}

/** 跳過鈕提至遮罩上的層級（active=false 復原原本層級） */
export function fgSkipButtonSortingOrder(active: boolean, baseOrder: number): number {
  return active ? FREE_GAME_LAYERS.skipButton : baseOrder;
}

/** 報獎期間隱藏盤面下方「本局贏分」：保留原可見狀態，退場原樣恢復 */
export interface RoundWinHideState {
  savedVisible: boolean;
}

export function hideRoundWinForIntro(wasVisible: boolean): RoundWinHideState {
  return { savedVisible: wasVisible };
}

export function restoreRoundWinFromIntro(state: RoundWinHideState | null): boolean | null {
  return state ? state.savedVisible : null;
}

export interface FgTrailSpec {
  x: number;
  y: number;
  length: number;
  angleDeg: number;
  /** false＝命中格在宣告卡內（或中央格），不畫線避免覆蓋宣告卡（仍保留條目對應 SCATTER 顆數） */
  visible: boolean;
}

/** 宣告卡尺寸（與 Slot53.scene 的 Card 節點一致；星軌由卡片外緣畫到各 SCATTER） */
export const FG_CARD_HALF_W = 280;
export const FG_CARD_HALF_H = 190;
const FG_TRAIL_CARD_OVERLAP = 4; // 起點略壓進卡片外緣，避免接縫空隙
const FG_TRAIL_MIN_LEN = 16;

/**
 * 依實際命中 SCATTER 儲存格動態生成星軌（3/4/5 顆各一條）：
 * 座標以盤面中心為原點；每條由「宣告卡外緣」沿射線畫到該 SCATTER 中心，
 * 讓卡片外緣到 SCATTER 的段落清楚可見；命中格在卡片內或中央格時不畫線。
 */
export function buildFreeGameTrails(
  cells: readonly (readonly [number, number])[],
  pitch: number,
  columns: number,
  cardHalfW: number = FG_CARD_HALF_W,
  cardHalfH: number = FG_CARD_HALF_H,
): FgTrailSpec[] {
  const out: FgTrailSpec[] = [];
  for (const [col, row] of cells) {
    const cx = (col - (columns - 1) / 2) * pitch;
    const cy = (1 - row) * pitch;
    const dist = Math.hypot(cx, cy);
    if (dist < 1) {
      out.push({ x: cx, y: cy, length: 0, angleDeg: 0, visible: false });
      continue;
    }
    const ux = cx / dist;
    const uy = cy / dist;
    const tx = Math.abs(ux) > 1e-4 ? cardHalfW / Math.abs(ux) : Infinity;
    const ty = Math.abs(uy) > 1e-4 ? cardHalfH / Math.abs(uy) : Infinity;
    const cardEdge = Math.min(tx, ty);
    const startR = cardEdge - FG_TRAIL_CARD_OVERLAP;
    const length = dist - startR;
    if (length < FG_TRAIL_MIN_LEN) {
      out.push({ x: cx, y: cy, length: 0, angleDeg: 0, visible: false });
      continue;
    }
    const x = ux * startR;
    const y = uy * startR;
    const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
    out.push({ x, y, length, angleDeg, visible: true });
  }
  return out;
}
