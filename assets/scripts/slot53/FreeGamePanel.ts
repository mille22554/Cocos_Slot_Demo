// 右側免費遊戲資訊區（prefab 參照；預設隱藏，由 Slot53App.setFreeGameInfo 更新）
import { _decorator, Component, Label, Node, UITransform } from 'cc';
import { MULTIPLIER_UPGRADE_PROGRESS } from '../common/slot53Config';
import { formatAmount } from '../common/uiKit';

const { ccclass, property } = _decorator;

export interface FreeGameDisplayInfo {
  remaining: number;
  multiplier: number;
  progress: number;
  totalWin: number;
  active?: boolean;
}

const PROGRESS_BAR_WIDTH = 196; // 對應 prefab 的 ProgressBar 寬度

@ccclass('FreeGamePanel')
export class FreeGamePanel extends Component {
  @property(Label) remainingLabel: Label | null = null;
  @property(Label) multiplierLabel: Label | null = null;
  @property(Label) totalWinLabel: Label | null = null;
  @property(Label) progressLabel: Label | null = null;
  // ProgressFill：錨點 (0, 0.5)，靠 UITransform 寬度表現進度
  @property(Node) progressFill: Node | null = null;

  /** 傳入 null 隱藏；傳入資訊則顯示並更新（後續步驟接假後端結果） */
  setInfo(info: FreeGameDisplayInfo | null): void {
    if (!info) {
      this.node.active = false;
      return;
    }
    this.node.active = true;
    if (this.remainingLabel) {
      this.remainingLabel.string = String(info.remaining);
    }
    if (this.multiplierLabel) {
      this.multiplierLabel.string = `×${formatAmount(info.multiplier)}`;
    }
    if (this.totalWinLabel) {
      this.totalWinLabel.string = formatAmount(info.totalWin);
    }
    const progress = Math.max(0, Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, Math.floor(info.progress)));
    if (this.progressLabel) {
      this.progressLabel.string = `收集進度 ${progress} / ${MULTIPLIER_UPGRADE_PROGRESS}`;
    }
    this.updateProgressFill(progress);
  }

  private updateProgressFill(progress: number): void {
    if (!this.progressFill) {
      return;
    }
    if (progress <= 0) {
      this.progressFill.active = false;
      return;
    }
    this.progressFill.active = true;
    const transform = this.progressFill.getComponent(UITransform);
    if (!transform) {
      return;
    }
    const ratio = Math.min(1, progress / MULTIPLIER_UPGRADE_PROGRESS);
    const width = Math.max(8, PROGRESS_BAR_WIDTH * ratio);
    transform.setContentSize(width, transform.height);
  }
}
