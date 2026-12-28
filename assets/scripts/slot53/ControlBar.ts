// 下方操作列（prefab 參照）：按鈕事件在程式碼綁定，不用編輯器 Click Events
import { _decorator, Button, Component, Label, Sorting2D, sys } from 'cc';
import { fgSkipButtonSortingOrder } from '../common/freeGameIntro';
import { THEME } from '../common/theme';
import { formatAmount, hexColor } from '../common/uiKit';
import { nextSpeedTier, normalizeSpeedTier, SPEED_TIER_LABELS } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';
import { SoundPreferenceStore, detectStorage } from '../common/slot53Audio';
import type { StorageLike } from '../common/slot53Audio';

const { ccclass, property } = _decorator;

export interface ControlBarHandlers {
  onBetMinus: () => void;
  onBetPlus: () => void;
  onHelp: () => void;
  onStart?: () => void;
  onAuto?: () => void;
  onSpeedChange?: (tier: SpeedTier) => void;
  onSoundChange?: (on: boolean) => void;
  /** 實際生效的按鈕點擊（被點擊層擋住／鎖定／禁用不觸發） */
  onButtonClick?: () => void;
}

const SPEED_STORAGE_KEY = 'slot53.speed';

@ccclass('ControlBar')
export class ControlBar extends Component {
  @property(Button) betMinusButton: Button | null = null;
  @property(Button) betPlusButton: Button | null = null;
  @property(Button) startButton: Button | null = null;
  @property(Button) autoButton: Button | null = null;
  @property(Button) speedButton: Button | null = null;
  @property(Button) soundButton: Button | null = null;
  @property(Button) helpButton: Button | null = null;

  @property(Label) betValueLabel: Label | null = null;
  @property(Label) speedLabel: Label | null = null;
  @property(Label) soundLabel: Label | null = null;
  @property(Label) startLabel: Label | null = null;
  @property(Label) autoLabel: Label | null = null;

  private handlers: ControlBarHandlers | null = null;
  private speedTier: SpeedTier = 0;
  private soundOn = true;
  private locked = false;
  private busy = false;
  private autoActive = false;
  private atMin = false;
  private atMax = false;
  private initialized = false;
  private skipElevationSaved: { spriteOrder: number; labelOrder: number } | null = null;
  private soundStore: SoundPreferenceStore | null = null;

  onLoad(): void {
    this.ensureInitialized();
  }

  /** Slot53App 於 onLoad 綁定操作回呼 */
  setHandlers(handlers: ControlBarHandlers): void {
    this.handlers = handlers;
    this.ensureInitialized();
  }

  /** 同步目前下注顯示與 -/+ 到頂到底停用樣式 */
  setBetDisplay(bet: number, atMin: boolean, atMax: boolean): void {
    this.ensureInitialized();
    if (this.betValueLabel) {
      this.betValueLabel.string = formatAmount(bet);
    }
    this.atMin = atMin;
    this.atMax = atMax;
    this.refreshInteractivity();
  }

  /** 說明彈窗開啟時鎖定底層操作列 */
  setInteractionLocked(locked: boolean): void {
    this.ensureInitialized();
    this.locked = locked;
    this.refreshInteractivity();
  }

  /** 轉動／演出期間鎖定下注與其他按鈕；開始鍵保留可點（文字改為停止／跳過） */
  setBusy(busy: boolean, startText?: string): void {
    this.ensureInitialized();
    this.busy = busy;
    if (startText !== undefined && this.startLabel) {
      this.startLabel.string = startText;
    }
    this.refreshInteractivity();
  }

  /** 自動模式狀態：切換按鈕文字（自動／停止自動）、顏色與可互動性 */
  setAutoActive(active: boolean): void {
    this.ensureInitialized();
    this.autoActive = active;
    this.applyAutoVisual();
    this.refreshInteractivity();
  }

  /**
   * 免費遊戲報獎宣告卡：把開始鍵（忙碌時顯示「跳過」）提至遮罩上保持可辨識；
   * 退場時復原開始鍵與標籤原本的 Sorting2D 層級（不殘留）。
   */
  setSkipElevated(on: boolean): void {
    const button = this.startButton;
    if (!button) {
      return;
    }
    const spriteSorting = button.node.getComponent(Sorting2D);
    const labelNode = this.startLabel?.node ?? button.node.getChildByName('Label');
    const labelSorting = labelNode?.getComponent(Sorting2D) ?? null;
    if (on) {
      if (!this.skipElevationSaved) {
        this.skipElevationSaved = {
          spriteOrder: spriteSorting ? spriteSorting.sortingOrder : 120,
          labelOrder: labelSorting ? labelSorting.sortingOrder : 300,
        };
      }
      if (spriteSorting) {
        spriteSorting.sortingOrder = fgSkipButtonSortingOrder(true, this.skipElevationSaved.spriteOrder);
      }
      if (labelSorting) {
        labelSorting.sortingOrder = fgSkipButtonSortingOrder(true, this.skipElevationSaved.labelOrder);
      }
      return;
    }
    if (!this.skipElevationSaved) {
      return;
    }
    if (spriteSorting) {
      spriteSorting.sortingOrder = fgSkipButtonSortingOrder(false, this.skipElevationSaved.spriteOrder);
    }
    if (labelSorting) {
      labelSorting.sortingOrder = fgSkipButtonSortingOrder(false, this.skipElevationSaved.labelOrder);
    }
    this.skipElevationSaved = null;
  }

  /** 玩家目前選的加速檔位（0 一般／1 快／2 急速）；實際生效由轉動開始時鎖定 */
  getSpeedTier(): SpeedTier {
    return this.speedTier;
  }

  /** 程控設定加速檔位（debug 面板用）；仍遵守下一轉才生效與鎖定規則 */
  setSpeedTier(tier: SpeedTier): void {
    this.ensureInitialized();
    if (this.locked) {
      return;
    }
    const next = normalizeSpeedTier(tier);
    if (next === this.speedTier) {
      return;
    }
    this.speedTier = next;
    this.writeRaw(SPEED_STORAGE_KEY, String(this.speedTier));
    this.applySpeedVisual();
    this.handlers?.onSpeedChange?.(this.speedTier);
  }

  isSoundOn(): boolean {
    return this.soundOn;
  }

  private ensureInitialized(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    this.speedTier = normalizeSpeedTier(this.readRaw(SPEED_STORAGE_KEY));
    this.soundStore = new SoundPreferenceStore(this.resolveStorage());
    this.soundOn = this.soundStore.read();
    this.bindButtonEvents();
    this.applySpeedVisual();
    this.applySoundVisual();
    this.applyAutoVisual();
    this.refreshInteractivity();
  }

  private bindButtonEvents(): void {
    this.bindClick(this.betMinusButton, () => {
      if (!this.locked && !this.busy && !this.atMin) {
        this.handlers?.onButtonClick?.();
        this.handlers?.onBetMinus();
      }
    });
    this.bindClick(this.betPlusButton, () => {
      if (!this.locked && !this.busy && !this.atMax) {
        this.handlers?.onButtonClick?.();
        this.handlers?.onBetPlus();
      }
    });
    this.bindClick(this.startButton, () => {
      if (!this.locked) {
        this.handlers?.onButtonClick?.();
        this.handlers?.onStart?.();
      }
    });
    this.bindClick(this.autoButton, () => {
      // 自動進行中即使忙碌也允許點擊停止；非自動時維持忙碌鎖定
      if (!this.locked && (this.autoActive || !this.busy)) {
        this.handlers?.onButtonClick?.();
        this.handlers?.onAuto?.();
      }
    });
    this.bindClick(this.speedButton, () => {
      if (this.locked) {
        return;
      }
      this.handlers?.onButtonClick?.();
      this.toggleSpeed();
    });
    // 音效鈕：切關立即靜音不播點擊音；切開由音效服務播確認音
    this.bindClick(this.soundButton, () => this.toggleSound());
    this.bindClick(this.helpButton, () => {
      // 自動進行中可開說明頁（由 Slot53App 停止自動）；非自動時維持忙碌鎖定
      if (!this.locked && (this.autoActive || !this.busy)) {
        this.handlers?.onButtonClick?.();
        this.handlers?.onHelp();
      }
    });
  }

  private bindClick(button: Button | null, handler: () => void): void {
    if (!button) {
      return;
    }
    button.node.on(Button.EventType.CLICK, handler, this);
  }

  private refreshInteractivity(): void {
    const base = !this.locked && !this.busy;
    // 自動期間鎖定下注調整（含回合間隔 IDLE），手動下注才看 busy
    const canBet = base && !this.autoActive;
    this.setButtonInteractable(this.betMinusButton, canBet && !this.atMin);
    this.setButtonInteractable(this.betPlusButton, canBet && !this.atMax);
    // 開始鍵在 busy 時仍可點（作為停止／跳過）；說明彈窗開啟時才鎖定
    this.setButtonInteractable(this.startButton, !this.locked);
    // 自動進行中（含 busy）可點停止；非自動時 busy 鎖定避免和手動互相干擾
    this.setButtonInteractable(this.autoButton, !this.locked && (this.autoActive || !this.busy));
    // 加速鈕比照 sample Turbo：轉動中、自動中也能按，下一轉才生效
    this.setButtonInteractable(this.speedButton, !this.locked);
    this.setButtonInteractable(this.soundButton, base);
    this.setButtonInteractable(this.helpButton, !this.locked && (this.autoActive || !this.busy));
  }

  private setButtonInteractable(button: Button | null, enabled: boolean): void {
    if (button) {
      button.interactable = enabled;
    }
  }

  private toggleSpeed(): void {
    this.setSpeedTier(nextSpeedTier(this.speedTier));
  }

  private toggleSound(): void {
    if (this.locked || this.busy) {
      return;
    }
    this.soundOn = !this.soundOn;
    this.soundStore?.write(this.soundOn);
    this.applySoundVisual();
    this.handlers?.onSoundChange?.(this.soundOn);
  }

  private applySpeedVisual(): void {
    if (!this.speedLabel) {
      return;
    }
    this.speedLabel.string = `加速：${SPEED_TIER_LABELS[this.speedTier]}`;
    this.speedLabel.color = hexColor(this.speedTier > 0 ? THEME.toggleOnStroke : THEME.textSecondary);
  }

  private applySoundVisual(): void {
    if (!this.soundLabel) {
      return;
    }
    this.soundLabel.string = `音效：${this.soundOn ? '開' : '關'}`;
    this.soundLabel.color = hexColor(this.soundOn ? THEME.toggleOnStroke : THEME.textSecondary);
  }

  private applyAutoVisual(): void {
    if (!this.autoLabel) {
      return;
    }
    this.autoLabel.string = this.autoActive ? '停止自動' : '自動';
    this.autoLabel.color = hexColor(this.autoActive ? THEME.toggleOnStroke : THEME.textPrimary);
  }

  private resolveStorage(): StorageLike | null {
    try {
      return detectStorage(sys.localStorage as unknown as StorageLike);
    } catch {
      // localStorage 不可用時降級記憶體
      return null;
    }
  }

  private readRaw(key: string): string | null {
    try {
      return sys.localStorage.getItem(key);
    } catch {
      // localStorage 不可用時用預設值
      return null;
    }
  }

  private writeRaw(key: string, value: string): void {
    try {
      sys.localStorage.setItem(key, value);
    } catch {
      // localStorage 不可用時忽略（僅本次失效）
    }
  }
}
