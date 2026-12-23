// 右側免費遊戲資訊區（本步驟靜態樣式、預設隱藏；setFreeGameInfo 介面留給後續步驟）
import { _decorator, Component, Graphics } from 'cc';
import type { Label } from 'cc';
import {
  MAX_FREE_MULTIPLIER,
  MULTIPLIER_UPGRADE_PROGRESS,
} from '../common/slot53Config';
import { THEME } from '../common/theme';
import {
  createLabel,
  createUiNode,
  drawRoundRect,
  formatAmount,
  hexColor,
} from '../common/uiKit';

const { ccclass } = _decorator;

export interface FreeGameDisplayInfo {
  remaining: number;
  multiplier: number;
  progress: number;
  totalWin: number;
  active?: boolean;
}

const PANEL_WIDTH = 260;
const PANEL_HEIGHT = 224;
const BAR_WIDTH = 196;
const BAR_HEIGHT = 14;

@ccclass('FreeGamePanel')
export class FreeGamePanel extends Component {
  private remainingLabel!: Label;
  private multiplierLabel!: Label;
  private totalWinLabel!: Label;
  private progressLabel!: Label;
  private progressGraphics!: Graphics;
  private built = false;

  build(): void {
    if (this.built) {
      return;
    }
    this.built = true;

    // 面板底色與邊框
    const bg = this.node.getComponent(Graphics) ?? this.node.addComponent(Graphics);
    drawRoundRect(bg, PANEL_WIDTH, PANEL_HEIGHT, 18, THEME.panelAlt, THEME.panelBorder, 2);

    // 標題
    createLabel(this.node, '免費遊戲', {
      name: 'Title',
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 224,
      height: 28,
      x: 0,
      y: 88,
      align: 'left',
      valign: 'center',
    });

    this.remainingLabel = this.createRow('剩餘次數', 52);
    this.multiplierLabel = this.createRow('倍率', 20);
    this.totalWinLabel = this.createRow('累積贏分', -12);

    this.progressLabel = createLabel(this.node, `收集進度 0 / ${MULTIPLIER_UPGRADE_PROGRESS}`, {
      name: 'ProgressLabel',
      fontSize: 14,
      lineHeight: 18,
      color: THEME.textSecondary,
      width: 224,
      height: 20,
      x: 0,
      y: -48,
      align: 'left',
      valign: 'center',
    });

    const barNode = createUiNode('ProgressBar', this.node, BAR_WIDTH, BAR_HEIGHT, 0, -72);
    this.progressGraphics = barNode.addComponent(Graphics);
    this.redrawProgress(0);

    createLabel(this.node, `每收集 1 個星幣進度 +1，滿 ${MULTIPLIER_UPGRADE_PROGRESS} 升倍率（上限 ×${MAX_FREE_MULTIPLIER}）`, {
      name: 'Note',
      fontSize: 11,
      lineHeight: 14,
      color: THEME.textMuted,
      width: 224,
      height: 30,
      x: 0,
      y: -94,
      align: 'left',
      valign: 'center',
      wrap: true,
    });
  }

  private createRow(title: string, y: number): Label {
    createLabel(this.node, title, {
      name: `${title}Name`,
      fontSize: 16,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 120,
      height: 24,
      x: -56,
      y,
      align: 'left',
      valign: 'center',
    });
    return createLabel(this.node, '-', {
      name: `${title}Value`,
      fontSize: 20,
      lineHeight: 24,
      color: THEME.textPrimary,
      width: 90,
      height: 26,
      x: 70,
      y,
      align: 'right',
      valign: 'center',
    });
  }

  /** 傳入 null 隱藏；傳入資訊則顯示並更新（後續步驟接假後端結果） */
  setInfo(info: FreeGameDisplayInfo | null): void {
    if (!this.built) {
      this.build();
    }
    if (!info) {
      this.node.active = false;
      return;
    }
    this.node.active = true;
    this.remainingLabel.string = String(info.remaining);
    this.multiplierLabel.string = `×${formatAmount(info.multiplier)}`;
    this.totalWinLabel.string = formatAmount(info.totalWin);
    const progress = Math.max(0, Math.min(MULTIPLIER_UPGRADE_PROGRESS - 1, info.progress));
    this.progressLabel.string = `收集進度 ${progress} / ${MULTIPLIER_UPGRADE_PROGRESS}`;
    this.redrawProgress(progress);
  }

  private redrawProgress(progress: number): void {
    const g = this.progressGraphics;
    g.clear();
    g.fillColor = hexColor(THEME.progressTrack);
    g.roundRect(-BAR_WIDTH / 2, -BAR_HEIGHT / 2, BAR_WIDTH, BAR_HEIGHT, BAR_HEIGHT / 2);
    g.fill();

    if (progress <= 0) {
      return;
    }
    const ratio = Math.min(1, progress / MULTIPLIER_UPGRADE_PROGRESS);
    const fillWidth = Math.max(8, BAR_WIDTH * ratio);
    g.fillColor = hexColor(THEME.progressFill);
    g.roundRect(-BAR_WIDTH / 2, -BAR_HEIGHT / 2, fillWidth, BAR_HEIGHT, Math.min(BAR_HEIGHT / 2, fillWidth / 2));
    g.fill();
  }
}
