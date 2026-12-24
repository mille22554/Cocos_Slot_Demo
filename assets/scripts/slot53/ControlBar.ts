// 下方操作列（prefab 參照）：按鈕事件在程式碼綁定，不用編輯器 Click Events
import { _decorator, Button, Component, Label, sys } from 'cc';
import { THEME } from '../common/theme';
import { formatAmount, hexColor } from '../common/uiKit';
import { nextSpeedTier, normalizeSpeedTier, SPEED_TIER_LABELS } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';

const { ccclass, property } = _decorator;

export interface ControlBarHandlers {
  onBetMinus: () => void;
  onBetPlus: () => void;
  onHelp: () => void;
  onStart?: () => void;
  onAuto?: () => void;
  onSpeedChange?: (tier: SpeedTier) => void;
  onSoundChange?: (on: boolean) => void;
}

const SPEED_STORAGE_KEY = 'slot53.speed';
const SOUND_STORAGE_KEY = 'slot53.sound';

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

  private handlers: ControlBarHandlers | null = null;
  private speedTier: SpeedTier = 0;
  private soundOn = true;
  private locked = false;
  private busy = false;
  private atMin = false;
  private atMax = false;
  private initialized = false;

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

  /** 玩家目前選的加速檔位（0 一般／1 快／2 急速）；實際生效由轉動開始時鎖定 */
  getSpeedTier(): SpeedTier {
    return this.speedTier;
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
    this.soundOn = this.readFlag(SOUND_STORAGE_KEY, true);
    this.bindButtonEvents();
    this.applySpeedVisual();
    this.applySoundVisual();
    this.refreshInteractivity();
  }

  private bindButtonEvents(): void {
    this.bindClick(this.betMinusButton, () => {
      if (!this.locked && !this.busy) {
        this.handlers?.onBetMinus();
      }
    });
    this.bindClick(this.betPlusButton, () => {
      if (!this.locked && !this.busy) {
        this.handlers?.onBetPlus();
      }
    });
    this.bindClick(this.startButton, () => {
      if (!this.locked) {
        this.handlers?.onStart?.();
      }
    });
    this.bindClick(this.autoButton, () => {
      if (!this.locked && !this.busy) {
        this.handlers?.onAuto?.();
      }
    });
    this.bindClick(this.speedButton, () => this.toggleSpeed());
    this.bindClick(this.soundButton, () => this.toggleSound());
    this.bindClick(this.helpButton, () => {
      if (!this.locked && !this.busy) {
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
    this.setButtonInteractable(this.betMinusButton, base && !this.atMin);
    this.setButtonInteractable(this.betPlusButton, base && !this.atMax);
    // 開始鍵在 busy 時仍可點（作為停止／跳過）；說明彈窗開啟時才鎖定
    this.setButtonInteractable(this.startButton, !this.locked);
    this.setButtonInteractable(this.autoButton, base);
    // 加速鈕比照 sample Turbo：轉動中也能按，切到下一段、下一轉才生效
    this.setButtonInteractable(this.speedButton, !this.locked);
    this.setButtonInteractable(this.soundButton, base);
    this.setButtonInteractable(this.helpButton, base);
  }

  private setButtonInteractable(button: Button | null, enabled: boolean): void {
    if (button) {
      button.interactable = enabled;
    }
  }

  private toggleSpeed(): void {
    if (this.locked) {
      return;
    }
    this.speedTier = nextSpeedTier(this.speedTier);
    this.writeRaw(SPEED_STORAGE_KEY, String(this.speedTier));
    this.applySpeedVisual();
    this.handlers?.onSpeedChange?.(this.speedTier);
  }

  private toggleSound(): void {
    if (this.locked || this.busy) {
      return;
    }
    this.soundOn = !this.soundOn;
    this.writeFlag(SOUND_STORAGE_KEY, this.soundOn);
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

  private readFlag(key: string, defaultValue: boolean): boolean {
    const raw = this.readRaw(key);
    if (raw === '1') {
      return true;
    }
    if (raw === '0') {
      return false;
    }
    return defaultValue;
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

  private writeFlag(key: string, value: boolean): void {
    this.writeRaw(key, value ? '1' : '0');
  }
}
