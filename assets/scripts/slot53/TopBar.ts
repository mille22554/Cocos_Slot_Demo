// 上方列（prefab 參照）：只更新餘額／下注／贏分文字
import { _decorator, Component, Label } from 'cc';
import { formatAmount } from '../common/uiKit';
import { formatIntegerAmount } from '../common/format';

const { ccclass, property } = _decorator;

@ccclass('TopBar')
export class TopBar extends Component {
  @property(Label) balanceLabel: Label | null = null;
  @property(Label) betLabel: Label | null = null;
  @property(Label) winLabel: Label | null = null;

  setBalance(value: number): void {
    if (this.balanceLabel) {
      this.balanceLabel.string = formatIntegerAmount(value);
    }
  }

  setBet(value: number): void {
    if (this.betLabel) {
      this.betLabel.string = formatAmount(value);
    }
  }

  setWin(value: number): void {
    if (this.winLabel) {
      this.winLabel.string = formatIntegerAmount(value);
    }
  }
}
