// 免費遊戲狀態：剩餘次數、倍率、收集進度、累積派彩、鎖定下注
import {
  MAX_FREE_MULTIPLIER,
  MIN_FREE_MULTIPLIER,
  MULTIPLIER_UPGRADE_PROGRESS,
} from '../common/slot53Config';
import { roundMoney } from './wallet';

export interface FreeGameSnapshot {
  active: boolean;
  remaining: number;
  multiplier: number;
  progress: number;
  totalWin: number;
  bet: number;
}

export class FreeGameState {
  remaining = 0;
  multiplier = MIN_FREE_MULTIPLIER;
  progress = 0;
  totalWin = 0;
  bet = 0;

  isActive(): boolean {
    return this.remaining > 0;
  }

  /** 基本局觸發免費遊戲：重置倍率與進度，鎖定觸發當局下注 */
  start(freeSpins: number, bet: number): void {
    this.remaining = freeSpins;
    this.multiplier = MIN_FREE_MULTIPLIER;
    this.progress = 0;
    this.totalWin = 0;
    this.bet = bet;
  }

  /** 本局免費遊戲扣掉一次 */
  consumeSpin(): void {
    if (this.remaining > 0) {
      this.remaining -= 1;
    }
  }

  /** 再觸發：次數累加 */
  addRetrigger(freeSpins: number): void {
    this.remaining += freeSpins;
  }

  /**
   * 本局收集到的 MONEY 數量：每個進度 +1，滿門檻（MULTIPLIER_UPGRADE_PROGRESS，v1.1 為 6）
   * 倍率 +1（上限 ×10）、進度歸零。
   * 倍率升級從下一局才開始套用（呼叫端需在本局派彩計算完再呼叫）。
   */
  recordMoney(count: number): void {
    if (count <= 0) {
      return;
    }
    if (this.multiplier >= MAX_FREE_MULTIPLIER) {
      this.progress = Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, this.progress + count);
      return;
    }
    this.progress += count;
    while (this.progress >= MULTIPLIER_UPGRADE_PROGRESS && this.multiplier < MAX_FREE_MULTIPLIER) {
      this.progress -= MULTIPLIER_UPGRADE_PROGRESS;
      this.multiplier += 1;
    }
    if (this.multiplier >= MAX_FREE_MULTIPLIER) {
      this.progress = Math.min(this.progress, MULTIPLIER_UPGRADE_PROGRESS - 1);
    }
  }

  /** 累積本輪免費遊戲派彩 */
  accumulate(win: number): void {
    this.totalWin = roundMoney(this.totalWin + win);
  }

  /** 免費遊戲結束：狀態重置 */
  end(): void {
    this.remaining = 0;
    this.multiplier = MIN_FREE_MULTIPLIER;
    this.progress = 0;
    this.totalWin = 0;
    this.bet = 0;
  }

  snapshot(): FreeGameSnapshot {
    return {
      active: this.isActive(),
      remaining: this.remaining,
      multiplier: this.multiplier,
      progress: this.progress,
      totalWin: this.totalWin,
      bet: this.bet,
    };
  }
}
