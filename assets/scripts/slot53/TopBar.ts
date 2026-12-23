// 上方列：遊戲名、餘額、下注、贏分
import { _decorator, Component } from 'cc';
import type { Label } from 'cc';
import {
  DEFAULT_BET,
  GAME_TITLE,
  GAME_TITLE_EN,
  INITIAL_BALANCE,
} from '../common/slot53Config';
import { THEME } from '../common/theme';
import { createLabel, createPanel, formatAmount } from '../common/uiKit';

const { ccclass } = _decorator;

@ccclass('TopBar')
export class TopBar extends Component {
  private balanceLabel!: Label;
  private betLabel!: Label;
  private winLabel!: Label;
  private built = false;

  build(): void {
    if (this.built) {
      return;
    }
    this.built = true;

    createLabel(this.node, GAME_TITLE, {
      name: 'Title',
      fontSize: 32,
      lineHeight: 38,
      color: THEME.textPrimary,
      width: 230,
      height: 40,
      x: -500,
      y: 4,
      align: 'center',
      valign: 'center',
    });
    createLabel(this.node, GAME_TITLE_EN, {
      name: 'TitleEn',
      fontSize: 13,
      lineHeight: 16,
      color: THEME.textSecondary,
      width: 230,
      height: 18,
      x: -500,
      y: -24,
      align: 'center',
      valign: 'center',
    });

    this.balanceLabel = this.createStatCard('餘額', formatAmount(INITIAL_BALANCE), -215);
    this.betLabel = this.createStatCard('下注', formatAmount(DEFAULT_BET), 85);
    this.winLabel = this.createStatCard('贏分', formatAmount(0), 385);
  }

  private createStatCard(title: string, initialValue: string, x: number): Label {
    const card = createPanel(this.node, `${title}Card`, 280, 58, x, 0, THEME.panelAlt, THEME.panelBorder, 16, 2);
    createLabel(card.node, title, {
      name: 'Name',
      fontSize: 16,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 100,
      height: 24,
      x: -80,
      y: 0,
      align: 'left',
      valign: 'center',
    });
    return createLabel(card.node, initialValue, {
      name: 'Value',
      fontSize: 28,
      lineHeight: 34,
      color: THEME.textPrimary,
      width: 160,
      height: 36,
      x: 48,
      y: 0,
      align: 'right',
      valign: 'center',
    });
  }

  setBalance(value: number): void {
    this.balanceLabel.string = formatAmount(value);
  }

  setBet(value: number): void {
    this.betLabel.string = formatAmount(value);
  }

  setWin(value: number): void {
    this.winLabel.string = formatAmount(value);
  }
}
