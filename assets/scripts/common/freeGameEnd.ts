// 免費遊戲結束結算卡純邏輯：文字、數值格式、等比縮字、列版面（不依賴 cc）
import { countUpIntegerValue, formatAmount, formatIntegerAmount } from './format';
import { freeGameIntroTimings } from './freeGameIntro';
import type { FreeGameIntroTimings } from './freeGameIntro';
import type { SpeedProfile, SpeedTier } from './speedTiers';

/** 結算卡尺寸（沿用報獎卡內緣：扣金邊飾角後 ±240×±150） */
export const FREE_GAME_END_CARD = {
  width: 560,
  height: 380,
  halfW: 280,
  halfH: 190,
  inset: 40,
  innerHalfW: 240,
  innerHalfH: 150,
} as const;

export const FG_END_ROW_GAP = 18;
export const FG_END_AMOUNT_FONT = 45;
export const FG_END_AMOUNT_MAX_WIDTH = 440;

export type FreeGameEndRowName = 'Eyebrow' | 'Title' | 'AmountNumber' | 'StatsText' | 'HintPill';

export interface FreeGameEndRowLayout {
  name: FreeGameEndRowName;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 結算節奏：沿用報獎入場／退場淡出下限與自動關閉秒數；無金點故退場總長＝淡出 */
export function freeGameEndTimings(
  profile: Partial<SpeedProfile> | null | undefined,
  tier: SpeedTier,
  autoClose: boolean,
): FreeGameIntroTimings {
  const base = freeGameIntroTimings(profile, tier, autoClose);
  return { ...base, dotFlyMs: 0, exitTotalMs: base.exitFadeMs };
}

/** 小字統計列：後端兩個欄位（totalSpins／maxMultiplier）皆有才顯示，禁止前端自算缺失欄位 */
export function freeGameEndStatsText(totalSpins: unknown, maxMultiplier: unknown): string | null {
  const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (!valid(totalSpins) || !valid(maxMultiplier)) {
    return null;
  }
  const spins = Math.max(0, Math.floor(totalSpins));
  const mult = formatAmount(maxMultiplier);
  return `共${spins}次旋轉｜最高×${mult}`;
}

/** 結算總贏分：整數千分位、不加 + 號、0 直接顯示 0 */
export function formatSettlementAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0';
  }
  return formatIntegerAmount(Math.round(value));
}

/** count-up 顯示文字（整數千分位；progress=1 顯示最終值） */
export function settlementCountUpText(totalWin: number, progress: number): string {
  if (!Number.isFinite(totalWin) || totalWin <= 0) {
    return '0';
  }
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  if (p >= 1) {
    return formatSettlementAmount(totalWin);
  }
  return formatSettlementAmount(countUpIntegerValue(0, totalWin, p));
}

/** 字寬估算（與 verify-refs 相同規則：CJK／全形 1em、英數 0.56em、空格逗號句點 0.3em、+/- 0.6em、其他 0.5em） */
export function estimateFreeGameEndTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    if (/[\u2E80-\u9FFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch)) {
      width += fontSize;
    } else if (/[0-9A-Za-z]/.test(ch)) {
      width += fontSize * 0.56;
    } else if (ch === ' ' || ch === ',' || ch === '.') {
      width += fontSize * 0.3;
    } else if (ch === '+' || ch === '-') {
      width += fontSize * 0.6;
    } else {
      width += fontSize * 0.5;
    }
  }
  return width;
}

/** 大金額等比縮字係數（≤1）：以內區可用寬度換算，確保不溢出 */
export function fitFreeGameEndAmountScale(
  text: string,
  fontSize: number = FG_END_AMOUNT_FONT,
  maxWidth: number = FG_END_AMOUNT_MAX_WIDTH,
): number {
  const width = estimateFreeGameEndTextWidth(text, fontSize);
  if (width <= maxWidth || width <= 0) {
    return 1;
  }
  return maxWidth / width;
}

/** 結算卡垂直列版面：全部水平置中 x=0、垂直排列、整組置中於卡內區（可隱藏統計列不留空洞） */
export function layoutFreeGameEndRows(statsVisible: boolean): FreeGameEndRowLayout[] {
  const rows: { name: FreeGameEndRowName; w: number; h: number }[] = [
    { name: 'Eyebrow', w: 360, h: 18 },
    { name: 'Title', w: 360, h: 40 },
    { name: 'AmountNumber', w: 440, h: 56 },
  ];
  if (statsVisible) {
    rows.push({ name: 'StatsText', w: 440, h: 22 });
  }
  rows.push({ name: 'HintPill', w: 300, h: 36 });
  const totalHeight = rows.reduce((sum, r) => sum + r.h, 0) + FG_END_ROW_GAP * (rows.length - 1);
  let top = totalHeight / 2;
  const out: FreeGameEndRowLayout[] = [];
  for (const row of rows) {
    out.push({ name: row.name, x: 0, y: top - row.h / 2, w: row.w, h: row.h });
    top -= row.h + FG_END_ROW_GAP;
  }
  return out;
}
