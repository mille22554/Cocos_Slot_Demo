// 下方操作列：下注 -/+、開始、自動、加速、音效、說明（本步僅 UI 與開關保存）
import { _decorator, Component, sys } from 'cc';
import type { Label } from 'cc';
import { DEFAULT_BET } from '../common/slot53Config';
import { THEME } from '../common/theme';
import { createButton, createLabel, createPanel, formatAmount } from '../common/uiKit';
import type { ButtonHandle } from '../common/uiKit';

const { ccclass } = _decorator;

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
  private handlers: ControlBarHandlers | null = null;
  private betLabel!: Label;
  private betMinusBtn!: ButtonHandle;
  private betPlusBtn!: ButtonHandle;
  private startBtn!: ButtonHandle;
  private autoBtn!: ButtonHandle;
  private speedBtn!: ButtonHandle;
  private soundBtn!: ButtonHandle;
  private helpBtn!: ButtonHandle;
  private speedOn = false;
  private soundOn = true;
  private locked = false;
  private atMin = false;
  private atMax = false;
  private built = false;

  build(handlers: ControlBarHandlers): void {
    if (this.built) {
      return;
    }
    this.built = true;
    this.handlers = handlers;

    // 依序置中排列：下注 -、下注顯示、下注 +、開始、自動、加速、音效、說明
    const items: { key: string; width: number; gapAfter: number }[] = [
      { key: 'minus', width: 64, gapAfter: 8 },
      { key: 'pill', width: 118, gapAfter: 8 },
      { key: 'plus', width: 64, gapAfter: 24 },
      { key: 'start', width: 190, gapAfter: 24 },
      { key: 'auto', width: 100, gapAfter: 14 },
      { key: 'speed', width: 126, gapAfter: 14 },
      { key: 'sound', width: 126, gapAfter: 14 },
      { key: 'help', width: 96, gapAfter: 0 },
    ];
    const totalWidth = items.reduce((sum, item) => sum + item.width + item.gapAfter, 0);
    let cursor = -totalWidth / 2;
    const xByKey: Record<string, number> = {};
    for (const item of items) {
      xByKey[item.key] = cursor + item.width / 2;
      cursor += item.width + item.gapAfter;
    }

    this.betMinusBtn = createButton(this.node, {
      name: 'BetMinusButton',
      text: '-',
      width: 64,
      height: 64,
      x: xByKey.minus,
      fontSize: 30,
      onClick: () => {
        if (!this.locked) {
          this.handlers?.onBetMinus();
        }
      },
    });

    const pill = createPanel(this.node, 'BetPill', 118, 64, xByKey.pill, 0, THEME.panelAlt, THEME.panelBorder, 16, 2);
    createLabel(pill.node, '下注', {
      name: 'BetPillCaption',
      fontSize: 12,
      lineHeight: 16,
      color: THEME.textSecondary,
      width: 100,
      height: 16,
      x: 0,
      y: 16,
      align: 'center',
      valign: 'center',
    });
    this.betLabel = createLabel(pill.node, formatAmount(DEFAULT_BET), {
      name: 'BetPillValue',
      fontSize: 24,
      lineHeight: 28,
      color: THEME.textPrimary,
      width: 106,
      height: 28,
      x: 0,
      y: -8,
      align: 'center',
      valign: 'center',
    });

    this.betPlusBtn = createButton(this.node, {
      name: 'BetPlusButton',
      text: '+',
      width: 64,
      height: 64,
      x: xByKey.plus,
      fontSize: 30,
      onClick: () => {
        if (!this.locked) {
          this.handlers?.onBetPlus();
        }
      },
    });

    this.startBtn = createButton(this.node, {
      name: 'StartButton',
      text: '開始',
      width: 190,
      height: 66,
      x: xByKey.start,
      fontSize: 30,
      fill: THEME.primaryButtonFill,
      stroke: THEME.primaryButtonStroke,
      textColor: THEME.primaryButtonText,
      radius: 22,
      strokeWidth: 3,
      onClick: () => {
        if (!this.locked) {
          this.handlers?.onStart?.();
        }
      },
    });

    this.autoBtn = createButton(this.node, {
      name: 'AutoButton',
      text: '自動',
      width: 100,
      height: 64,
      x: xByKey.auto,
      fontSize: 22,
      onClick: () => {
        if (!this.locked) {
          this.handlers?.onAuto?.();
        }
      },
    });

    this.speedOn = this.readFlag(SPEED_STORAGE_KEY, false);
    this.speedBtn = createButton(this.node, {
      name: 'SpeedButton',
      text: '',
      width: 126,
      height: 64,
      x: xByKey.speed,
      fontSize: 19,
      onClick: () => this.toggleSpeed(),
    });
    this.applySpeedVisual();

    this.soundOn = this.readFlag(SOUND_STORAGE_KEY, true);
    this.soundBtn = createButton(this.node, {
      name: 'SoundButton',
      text: '',
      width: 126,
      height: 64,
      x: xByKey.sound,
      fontSize: 19,
      onClick: () => this.toggleSound(),
    });
    this.applySoundVisual();

    this.helpBtn = createButton(this.node, {
      name: 'HelpButton',
      text: '說明',
      width: 96,
      height: 64,
      x: xByKey.help,
      fontSize: 22,
      onClick: () => {
        if (!this.locked) {
          this.handlers?.onHelp();
        }
      },
    });

    this.refreshInteractivity();
  }

  /** 同步目前下注顯示與 -/+ 到頂到底停用樣式 */
  setBetDisplay(bet: number, atMin: boolean, atMax: boolean): void {
    if (!this.built) {
      return;
    }
    this.betLabel.string = formatAmount(bet);
    this.atMin = atMin;
    this.atMax = atMax;
    this.refreshInteractivity();
  }

  /** 說明彈窗開啟時鎖定底層操作列 */
  setInteractionLocked(locked: boolean): void {
    if (!this.built) {
      return;
    }
    this.locked = locked;
    this.refreshInteractivity();
  }

  isSpeedOn(): boolean {
    return this.speedOn;
  }

  isSoundOn(): boolean {
    return this.soundOn;
  }

  private refreshInteractivity(): void {
    const base = !this.locked;
    this.betMinusBtn.setEnabled(base && !this.atMin);
    this.betPlusBtn.setEnabled(base && !this.atMax);
    this.startBtn.setEnabled(base);
    this.autoBtn.setEnabled(base);
    this.speedBtn.setEnabled(base);
    this.soundBtn.setEnabled(base);
    this.helpBtn.setEnabled(base);
  }

  private toggleSpeed(): void {
    if (this.locked) {
      return;
    }
    this.speedOn = !this.speedOn;
    this.writeFlag(SPEED_STORAGE_KEY, this.speedOn);
    this.applySpeedVisual();
    this.handlers?.onSpeedChange?.(this.speedOn);
  }

  private toggleSound(): void {
    if (this.locked) {
      return;
    }
    this.soundOn = !this.soundOn;
    this.writeFlag(SOUND_STORAGE_KEY, this.soundOn);
    this.applySoundVisual();
    this.handlers?.onSoundChange?.(this.soundOn);
  }

  private applySpeedVisual(): void {
    this.speedBtn.setText(`加速：${this.speedOn ? '開' : '關'}`);
    if (this.speedOn) {
      this.speedBtn.setColors(THEME.toggleOnFill, THEME.toggleOnStroke, THEME.textPrimary);
    } else {
      this.speedBtn.setColors(THEME.toggleOffFill, THEME.toggleOffStroke, THEME.textPrimary);
    }
  }

  private applySoundVisual(): void {
    this.soundBtn.setText(`音效：${this.soundOn ? '開' : '關'}`);
    if (this.soundOn) {
      this.soundBtn.setColors(THEME.toggleOnFill, THEME.toggleOnStroke, THEME.textPrimary);
    } else {
      this.soundBtn.setColors(THEME.toggleOffFill, THEME.toggleOffStroke, THEME.textPrimary);
    }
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
