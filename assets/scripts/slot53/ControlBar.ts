// 下方操作列（prefab 參照）：按鈕事件在程式碼綁定，不用編輯器 Click Events
import { _decorator, Button, Component, Label, sys } from 'cc';
import { THEME } from '../common/theme';
import { formatAmount, hexColor } from '../common/uiKit';

const { ccclass, property } = _decorator;

export interface ControlBarHandlers {
  onBetMinus: () => void;
  onBetPlus: () => void;
  onHelp: () => void;
  onStart?: () => void;
  onAuto?: () => void;
  onSpeedChange?: (on: boolean) => void;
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
  private speedOn = false;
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

  isSpeedOn(): boolean {
    return this.speedOn;
  }

  isSoundOn(): boolean {
    return this.soundOn;
  }

  private ensureInitialized(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    this.speedOn = this.readFlag(SPEED_STORAGE_KEY, false);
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
    this.setButtonInteractable(this.speedButton, base);
    this.setButtonInteractable(this.soundButton, base);
    this.setButtonInteractable(this.helpButton, base);
  }

  private setButtonInteractable(button: Button | null, enabled: boolean): void {
    if (button) {
      button.interactable = enabled;
    }
  }

  private toggleSpeed(): void {
    if (this.locked || this.busy) {
      return;
    }
    this.speedOn = !this.speedOn;
    this.writeFlag(SPEED_STORAGE_KEY, this.speedOn);
    this.applySpeedVisual();
    this.handlers?.onSpeedChange?.(this.speedOn);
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
    this.speedLabel.string = `加速：${this.speedOn ? '開' : '關'}`;
    this.speedLabel.color = hexColor(this.speedOn ? THEME.toggleOnStroke : THEME.textSecondary);
  }

  private applySoundVisual(): void {
    if (!this.soundLabel) {
      return;
    }
    this.soundLabel.string = `音效：${this.soundOn ? '開' : '關'}`;
    this.soundLabel.color = hexColor(this.soundOn ? THEME.toggleOnStroke : THEME.textSecondary);
  }

  private readFlag(key: string, defaultValue: boolean): boolean {
    try {
      const raw = sys.localStorage.getItem(key);
      if (raw === '1') {
        return true;
      }
      if (raw === '0') {
        return false;
      }
    } catch {
      // localStorage 不可用時用預設值
    }
    return defaultValue;
  }

  private writeFlag(key: string, value: boolean): void {
    try {
      sys.localStorage.setItem(key, value ? '1' : '0');
    } catch {
      // localStorage 不可用時忽略（僅本次失效）
    }
  }
}
