// 右側免費遊戲資訊區（prefab 參照；預設隱藏，由 Slot53App.setFreeGameInfo 更新）
import { _decorator, Color, Component, Label, Node, tween, UITransform, Vec3 } from 'cc';
import type { Tween } from 'cc';
import { MULTIPLIER_UPGRADE_PROGRESS } from '../common/slot53Config';
import { formatAmount, hexColor } from '../common/uiKit';
import { formatIntegerAmount } from '../common/format';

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

  private pulseTween: Tween<Node> | null = null;
  private remainingBaseColor: Color | null = null;

  /** 金點抵達剩餘次數格：暖金短促脈衝（不改面板資料更新時機） */
  pulseRemaining(): void {
    const label = this.remainingLabel;
    if (!label) {
      return;
    }
    if (!this.remainingBaseColor) {
      this.remainingBaseColor = label.color.clone();
    }
    const node = label.node;
    const baseX = node.scale.x;
    const baseY = node.scale.y;
    this.pulseTween?.stop();
    label.color = hexColor('#FFE08A');
    this.pulseTween = tween(node)
      .to(0.12, { scale: new Vec3(baseX * 1.18, baseY * 1.18, 1) })
      .to(0.18, { scale: new Vec3(baseX, baseY, 1) })
      .call(() => {
        node.setScale(baseX, baseY, 1);
        if (this.remainingBaseColor) {
          label.color = this.remainingBaseColor;
        }
        this.pulseTween = null;
      })
      .start();
  }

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
      this.totalWinLabel.string = formatIntegerAmount(info.totalWin);
    }
    // 允許 6/6 滿格（跨門檻滿格演出、×10 封頂固定滿條）
    const progress = Math.max(0, Math.min(MULTIPLIER_UPGRADE_PROGRESS, Math.floor(info.progress)));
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
