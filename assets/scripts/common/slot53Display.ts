// 主遊戲＋免費遊戲 UI 顯示時序模型（純邏輯，不依賴 cc）
// state＝狀態層：spin 回應到達即時寫入；流程判斷只讀 state／後端快照，不讀 shown。
// shown＝UI 顯示層：起轉、停輪後演出、星幣／金點抵達、結算退出等時機才更新。
import { MAX_FREE_MULTIPLIER, MULTIPLIER_UPGRADE_PROGRESS } from './slot53Config';

/** 門檻滿格 6/6 停留時間（毫秒） */
export const UI_PROGRESS_FULL_HOLD_MS = 260;
/** 滿格歸零後、餘數前的停留時間（毫秒） */
export const UI_PROGRESS_ZERO_MS = 60;

export interface DisplayFreeGameInput {
  active: boolean;
  remaining: number;
  totalWin: number;
  progress: number;
  triggered: boolean;
  retriggered: boolean;
  justEnded: boolean;
}

export interface SpinResponseInput {
  isFreeSpin: boolean;
  balanceAfter: number;
  totalWin: number;
  /** 本局套用倍率（非下一局倍率） */
  multiplier: number;
  freeGame: DisplayFreeGameInput;
  /** 後端 getSnapshot().freeGame.multiplier：active 時為下一局有效倍率；結束局已重置 */
  snapshotMultiplier: number;
}

/** 狀態層（即時寫入；流程判斷使用） */
export interface UiState {
  balanceAfter: number;
  freeActive: boolean;
  freeRemaining: number;
  freeMultiplier: number;
  freeProgress: number;
  freeTotalWin: number;
  appliedMultiplier: number;
  spinTotalWin: number;
  triggered: boolean;
  retriggered: boolean;
  justEnded: boolean;
}

/** UI 顯示層（畫面實際顯示值） */
export interface UiShown {
  balance: number;
  win: number;
  roundWin: number;
  panelVisible: boolean;
  remaining: number;
  multiplier: number;
  /** 0..6（6＝滿格；×10 封頂固定 6/6） */
  progress: number;
  totalWin: number;
}

export interface PanelDisplayInfo {
  remaining: number;
  multiplier: number;
  progress: number;
  totalWin: number;
}

function toNumber(value: number, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export class Slot53DisplayModel {
  private stateValue: UiState;
  private shownValue: UiShown;

  private currentSpinIsFree = false;
  private currentSpinAppliedMultiplier = 1;
  private spinBaseTotalWin = 0;
  private spinStartShownRemaining = 0;

  /** 初次觸發剩餘次數：等報獎退場金點抵達才顯示 */
  private triggerRemainingPending = false;
  /** 再觸發 +N：等 +N 橫幅出現才加 */
  private retriggerPending = false;
  private retriggerAddedValue = 0;

  /** 滿格停留中 */
  private progressHoldMs = 0;
  /** 滿格歸零後、餘數前的停留 */
  private progressZeroMs = 0;
  /** 停留期間抵達的星幣增量 */
  private progressQueue = 0;
  /** 本局已到達的門檻數（給封頂判斷） */
  private thresholdsReached = 0;
  private progressCapped = false;

  /** 本局派彩演出是否已結束；倍率升級待顯示 */
  private payoutPresentationEnded = false;
  private pendingNextMultiplier: number | null = null;

  /** 跳過／中斷後，舊的延遲 callback 不得再覆蓋最終值 */
  private moneyCallbacksMuted = false;
  private flushedFinal = false;

  constructor(initialBalance = 0) {
    const balance = toNumber(initialBalance);
    this.stateValue = {
      balanceAfter: balance,
      freeActive: false,
      freeRemaining: 0,
      freeMultiplier: 1,
      freeProgress: 0,
      freeTotalWin: 0,
      appliedMultiplier: 1,
      spinTotalWin: 0,
      triggered: false,
      retriggered: false,
      justEnded: false,
    };
    this.shownValue = {
      balance,
      win: 0,
      roundWin: 0,
      panelVisible: false,
      remaining: 0,
      multiplier: 1,
      progress: 0,
      totalWin: 0,
    };
  }

  /** 狀態層（即時寫入；外部只讀） */
  get state(): UiState {
    return { ...this.stateValue };
  }

  /** UI 顯示層（畫面目前顯示值；外部只讀） */
  get shown(): UiShown {
    return { ...this.shownValue };
  }

  /** 本次再觸發實際增加次數（後端本次剩餘 − 起轉扣 1 後顯示剩餘）；供 +N 橫幅顯示 */
  get retriggerAdded(): number {
    return this.retriggerAddedValue;
  }

  getPanelInfo(): PanelDisplayInfo | null {
    if (!this.shownValue.panelVisible) {
      return null;
    }
    return {
      remaining: this.shownValue.remaining,
      multiplier: this.shownValue.multiplier,
      progress: this.shownValue.progress,
      totalWin: this.shownValue.totalWin,
    };
  }

  hasPendingTriggerRemaining(): boolean {
    return this.triggerRemainingPending;
  }

  /** 起轉（主遊戲）：扣注顯示、贏分與本局贏分歸零 */
  beginBaseSpin(bet: number): void {
    this.currentSpinIsFree = false;
    this.moneyCallbacksMuted = false;
    this.flushedFinal = false;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    this.thresholdsReached = 0;
    this.progressCapped = false;
    this.payoutPresentationEnded = false;
    this.pendingNextMultiplier = null;
    this.shownValue.balance = round2(this.shownValue.balance - toNumber(bet));
    this.shownValue.win = 0;
    this.shownValue.roundWin = 0;
    this.stateValue.spinTotalWin = 0;
  }

  /** 起轉（免費遊戲）：剩餘次數 −1、贏分與本局贏分歸零（不扣餘額） */
  beginFreeSpin(): void {
    this.currentSpinIsFree = true;
    // 先收斂前一局殘留的進度動畫與待更新倍率，再重設本局狀態
    this.settlePreviousProgress();
    this.moneyCallbacksMuted = false;
    this.flushedFinal = false;
    this.payoutPresentationEnded = false;
    this.pendingNextMultiplier = null;
    this.shownValue.win = 0;
    this.shownValue.roundWin = 0;
    this.stateValue.spinTotalWin = 0;
    this.spinStartShownRemaining = Math.max(0, Math.floor(this.shownValue.remaining) - 1);
    this.shownValue.remaining = this.spinStartShownRemaining;
    this.spinBaseTotalWin = this.stateValue.freeTotalWin;
    this.currentSpinAppliedMultiplier = this.shownValue.multiplier;
    this.thresholdsReached = 0;
    this.progressQueue = 0;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressCapped = this.shownValue.multiplier >= MAX_FREE_MULTIPLIER;
    if (this.progressCapped) {
      this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
    }
  }

  /** 回應到達：只即時寫入狀態層，不改任何 UI 顯示值（不劇透） */
  onResponse(input: SpinResponseInput): void {
    this.stateValue.balanceAfter = input.balanceAfter;
    this.stateValue.spinTotalWin = input.totalWin;
    this.stateValue.appliedMultiplier = input.multiplier;
    this.currentSpinAppliedMultiplier = input.multiplier;

    if (!input.isFreeSpin) {
      const baseFree = input.freeGame;
      this.stateValue.freeActive = baseFree.active;
      this.stateValue.freeRemaining = baseFree.remaining;
      this.stateValue.freeProgress = baseFree.progress;
      this.stateValue.freeTotalWin = baseFree.totalWin;
      this.stateValue.freeMultiplier = input.snapshotMultiplier;
      this.stateValue.triggered = baseFree.triggered;
      this.stateValue.retriggered = false;
      this.stateValue.justEnded = false;
      if (baseFree.triggered) {
        this.triggerRemainingPending = true;
      }
      this.retriggerPending = false;
      this.retriggerAddedValue = 0;
      return;
    }

    const free = input.freeGame;
    this.stateValue.freeActive = free.active;
    this.stateValue.freeRemaining = free.remaining;
    this.stateValue.freeProgress = free.progress;
    this.stateValue.freeTotalWin = free.totalWin;
    this.stateValue.triggered = false;
    this.stateValue.retriggered = free.retriggered;
    this.stateValue.justEnded = free.justEnded;
    // 倍率升級下一轉生效：active 時用快照（下一局倍率）；結束局保留本局套用倍率待結算清空
    this.stateValue.freeMultiplier = free.active ? input.snapshotMultiplier : input.multiplier;
    this.retriggerPending = free.retriggered;
    this.retriggerAddedValue = free.retriggered
      ? Math.max(0, Math.floor(free.remaining) - this.spinStartShownRemaining)
      : 0;
  }

  /** 報獎宣告卡開始：面板先顯示 0（初次觸發次數等金點飛抵才揭曉；重新掛上本次金點 callback） */
  onTriggerPanelShown(): void {
    this.shownValue.panelVisible = true;
    this.shownValue.remaining = 0;
    this.shownValue.multiplier = this.stateValue.freeMultiplier;
    this.shownValue.progress = 0;
    this.shownValue.totalWin = 0;
    this.triggerRemainingPending = this.stateValue.triggered;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    this.thresholdsReached = 0;
    this.progressCapped = false;
  }

  /** 報獎退場金點抵達：初次觸發剩餘次數才顯示 */
  onGoldDotArrived(): boolean {
    if (!this.triggerRemainingPending) {
      return false;
    }
    this.triggerRemainingPending = false;
    this.shownValue.remaining = Math.max(0, Math.floor(this.stateValue.freeRemaining));
    return true;
  }

  /** 再觸發 +N 橫幅出現：才把 +N 加進顯示剩餘次數 */
  onRetriggerBannerShown(): boolean {
    if (!this.retriggerPending) {
      return false;
    }
    this.retriggerPending = false;
    this.shownValue.remaining = Math.max(0, Math.floor(this.stateValue.freeRemaining));
    return true;
  }

  /** 贏分 count-up：UI 贏分更新；免費遊戲時累積贏分跟隨（起轉前累積 + 本局 count-up） */
  setSpinWinDisplayed(value: number): boolean {
    if (this.flushedFinal) {
      return false;
    }
    const v = Math.max(0, toNumber(value));
    let changed = false;
    if (this.shownValue.win !== v) {
      this.shownValue.win = v;
      changed = true;
    }
    if (this.currentSpinIsFree) {
      const total = round2(this.spinBaseTotalWin + v);
      if (this.shownValue.totalWin !== total) {
        this.shownValue.totalWin = total;
        changed = true;
      }
    }
    return changed;
  }

  /** 本局贏分最終文字對應數值（起轉歸零；派彩演出結束後顯示） */
  setRoundWinShown(value: number): boolean {
    const v = Math.max(0, toNumber(value));
    if (this.shownValue.roundWin === v) {
      return false;
    }
    this.shownValue.roundWin = v;
    return true;
  }

  /** 星幣飛行抵達：免費遊戲每顆 +1 進度；門檻演滿格→歸零→餘數 */
  onMoneyCoinArrived(): boolean {
    if (this.moneyCallbacksMuted || this.flushedFinal || !this.currentSpinIsFree) {
      return false;
    }
    if (this.progressCapped) {
      return false;
    }
    if (this.progressHoldMs > 0 || this.progressZeroMs > 0) {
      this.progressQueue += 1;
      return false;
    }
    return this.addProgressArrival();
  }

  private addProgressArrival(): boolean {
    if (this.shownValue.progress >= MULTIPLIER_UPGRADE_PROGRESS) {
      return false;
    }
    this.shownValue.progress += 1;
    if (this.shownValue.progress >= MULTIPLIER_UPGRADE_PROGRESS) {
      this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
      this.thresholdsReached += 1;
      const reachedMultiplier = this.currentSpinAppliedMultiplier + this.thresholdsReached;
      if (reachedMultiplier >= MAX_FREE_MULTIPLIER) {
        // ×10 封頂：停在 6/6 滿條不再增加
        this.progressCapped = true;
        this.progressHoldMs = 0;
        this.progressZeroMs = 0;
        this.progressQueue = 0;
      } else {
        this.progressHoldMs = UI_PROGRESS_FULL_HOLD_MS;
      }
    }
    return true;
  }

  /** 每幀推進：滿格停留→歸零→餘數；倍率升級等本局派彩演出結束後才更新 */
  tick(dtMs: number): boolean {
    if (this.flushedFinal) {
      return false;
    }
    const dt = Math.max(0, toNumber(dtMs));
    let changed = false;
    let holdJustFinished = false;
    if (this.progressHoldMs > 0 && !this.progressCapped) {
      this.progressHoldMs -= dt;
      if (this.progressHoldMs <= 0) {
        this.progressHoldMs = 0;
        this.shownValue.progress = 0;
        changed = true;
        holdJustFinished = true;
        if (this.progressQueue > 0) {
          this.progressZeroMs = UI_PROGRESS_ZERO_MS;
        }
      }
    }
    // 歸零停留必須另外跨過一段時間，不與滿格結束同一幀吃掉
    if (!holdJustFinished && this.progressZeroMs > 0 && !this.progressCapped) {
      this.progressZeroMs -= dt;
      if (this.progressZeroMs <= 0) {
        this.progressZeroMs = 0;
        while (this.progressQueue > 0 && !this.progressCapped) {
          this.progressQueue -= 1;
          if (this.addProgressArrival()) {
            changed = true;
          }
          if (this.progressHoldMs > 0 || this.progressCapped) {
            break;
          }
        }
      }
    }
    if (this.applyNextMultiplier()) {
      changed = true;
    }
    return changed;
  }

  /** 本局派彩演出結束：累積贏分落最終值；倍率升級於此後（且進度動畫完成）才更新顯示 */
  applyPayoutEnd(): boolean {
    let changed = false;
    this.payoutPresentationEnded = true;
    if (this.currentSpinIsFree) {
      const finalTotal = round2(this.stateValue.freeTotalWin);
      if (this.shownValue.totalWin !== finalTotal) {
        this.shownValue.totalWin = finalTotal;
        changed = true;
      }
      if (this.stateValue.justEnded) {
        if (this.shownValue.multiplier >= MAX_FREE_MULTIPLIER && this.shownValue.progress !== MULTIPLIER_UPGRADE_PROGRESS) {
          this.progressCapped = true;
          this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
          changed = true;
        }
      } else if (this.applyNextMultiplier()) {
        changed = true;
      }
      // 演出結束後，舊星幣 callback 不得再改顯示值
      this.moneyCallbacksMuted = true;
    }
    return changed;
  }

  /**
   * 倍率升級下一轉生效：需同時滿足「本局派彩演出結束」且「滿格→歸零→餘數進度動畫完成」才更新面板倍率；
   * 若進度動畫尚未演完，先記待更新倍率，待 tick 演完再套用。
   */
  private applyNextMultiplier(): boolean {
    if (!this.payoutPresentationEnded || !this.currentSpinIsFree || this.stateValue.justEnded) {
      return false;
    }
    if (!this.progressCapped && (this.progressHoldMs > 0 || this.progressZeroMs > 0 || this.progressQueue > 0)) {
      this.pendingNextMultiplier = this.stateValue.freeMultiplier;
      return false;
    }
    const nextMultiplier = this.pendingNextMultiplier ?? this.stateValue.freeMultiplier;
    this.pendingNextMultiplier = null;
    let changed = false;
    if (this.shownValue.multiplier !== nextMultiplier) {
      this.shownValue.multiplier = nextMultiplier;
      changed = true;
    }
    if (nextMultiplier >= MAX_FREE_MULTIPLIER) {
      this.progressCapped = true;
      if (this.shownValue.progress !== MULTIPLIER_UPGRADE_PROGRESS) {
        this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
        changed = true;
      }
    } else {
      const backendProgress = Math.max(
        0,
        Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, Math.floor(toNumber(this.stateValue.freeProgress))),
      );
      if (this.shownValue.progress !== backendProgress) {
        this.shownValue.progress = backendProgress;
        changed = true;
      }
    }
    return changed;
  }

  /** 餘額派彩入帳（沿用既有口徑：本局演出結束後套用 balanceAfter） */
  applyBalance(value: number): void {
    this.shownValue.balance = toNumber(value);
  }

  /** 結算卡退出：只清右側免費面板；頂列贏分／本局贏分／餘額保留到下次起轉歸零 */
  onSettlementExit(): boolean {
    this.shownValue.panelVisible = false;
    this.shownValue.remaining = 0;
    this.shownValue.multiplier = 1;
    this.shownValue.progress = 0;
    this.shownValue.totalWin = 0;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    this.progressCapped = false;
    this.thresholdsReached = 0;
    this.triggerRemainingPending = false;
    this.retriggerPending = false;
    this.pendingNextMultiplier = null;
    this.moneyCallbacksMuted = true;
    this.stateValue.freeActive = false;
    return true;
  }

  /** 跳過／中斷：一次同步最終值並取消所有延遲 callback（舊 callback 之後呼叫皆 no-op） */
  flushFinalForSkip(): boolean {
    this.moneyCallbacksMuted = true;
    this.flushedFinal = true;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    this.retriggerPending = false;
    this.triggerRemainingPending = false;
    this.pendingNextMultiplier = null;
    this.payoutPresentationEnded = true;
    this.shownValue.win = this.stateValue.spinTotalWin;
    this.shownValue.roundWin = this.stateValue.spinTotalWin;
    if (this.currentSpinIsFree && this.shownValue.panelVisible) {
      this.shownValue.remaining = Math.max(0, Math.floor(this.stateValue.freeRemaining));
      this.shownValue.totalWin = round2(this.stateValue.freeTotalWin);
      const finalMultiplier = this.stateValue.justEnded
        ? this.stateValue.appliedMultiplier
        : this.stateValue.freeMultiplier;
      this.shownValue.multiplier = finalMultiplier;
      if (finalMultiplier >= MAX_FREE_MULTIPLIER) {
        this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
        this.progressCapped = true;
      } else {
        this.shownValue.progress = Math.max(
          0,
          Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, Math.floor(this.stateValue.freeProgress)),
        );
        this.progressCapped = false;
      }
    }
    return true;
  }

  /** 免費遊戲流程中斷（錯誤）：隱藏面板並取消待觸發 callback */
  hidePanelForError(): void {
    this.shownValue.panelVisible = false;
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    this.triggerRemainingPending = false;
    this.retriggerPending = false;
    this.moneyCallbacksMuted = true;
  }

  /** 換下一局免費遊戲前，把前一局殘留的進度動畫收斂到後端最終值並套用待更新倍率 */
  private settlePreviousProgress(): void {
    this.progressHoldMs = 0;
    this.progressZeroMs = 0;
    this.progressQueue = 0;
    const nextMultiplier = this.pendingNextMultiplier ?? this.shownValue.multiplier;
    this.pendingNextMultiplier = null;
    if (this.payoutPresentationEnded && !this.stateValue.justEnded && this.stateValue.freeMultiplier > 0) {
      const resolved = this.stateValue.freeActive ? this.stateValue.freeMultiplier : nextMultiplier;
      this.shownValue.multiplier = resolved;
    }
    if (this.shownValue.multiplier >= MAX_FREE_MULTIPLIER) {
      this.progressCapped = true;
      this.shownValue.progress = MULTIPLIER_UPGRADE_PROGRESS;
    } else {
      this.progressCapped = false;
      this.shownValue.progress = Math.max(
        0,
        Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, Math.floor(this.stateValue.freeProgress)),
      );
    }
  }
}
