// 單一符號格視覺（prefab 參照）：icon、名稱、金額、高亮框
import { _decorator, Component, Label, Node, Sprite, Vec3, tween } from 'cc';
import type { SpriteFrame, Tween } from 'cc';
import type { Cell } from '../server/types';
import { DEFAULT_BET, SYMBOL_LABELS } from '../common/slot53Config';
import { formatAmount } from '../common/uiKit';

const { ccclass, property } = _decorator;

@ccclass('SymbolView')
export class SymbolView extends Component {
  @property(Sprite) icon: Sprite | null = null;
  @property(Label) nameLabel: Label | null = null;
  @property(Label) amountLabel: Label | null = null;
  @property(Node) highlight: Node | null = null;

  private highlighted = false;
  private scaleTween: Tween<Node> | null = null;

  onLoad(): void {
    this.highlighted = false;
    if (this.highlight) {
      this.highlight.active = false;
    }
    this.node.setScale(1, 1, 1);
  }

  /** 設定符號格內容；bet 只用在 MONEY 換算顯示金額（預設 DEFAULT_BET） */
  setSymbol(cell: Cell, spriteFrame: SpriteFrame | null, bet: number = DEFAULT_BET): void {
    if (this.icon) {
      this.icon.spriteFrame = spriteFrame;
    }

    if (this.nameLabel) {
      if (cell.symbol === 'WILD') {
        this.nameLabel.string = `WILD／${SYMBOL_LABELS.WILD}`;
      } else if (cell.symbol === 'SCATTER') {
        this.nameLabel.string = `SCATTER／${SYMBOL_LABELS.SCATTER}`;
      } else {
        this.nameLabel.string = SYMBOL_LABELS[cell.symbol];
      }
    }

    if (this.amountLabel) {
      if (cell.symbol === 'MONEY') {
        this.amountLabel.node.active = true;
        this.amountLabel.string = formatAmount(bet * (cell.moneyMultiplier ?? 1));
      } else {
        this.amountLabel.node.active = false;
        this.amountLabel.string = '';
      }
    }
  }

  /** 高亮相關（放大 + 發光邊框；步驟 3 演出沿用） */
  setHighlight(on: boolean): void {
    if (this.highlighted === on) {
      return;
    }
    this.highlighted = on;
    if (this.highlight) {
      this.highlight.active = on;
    }
    this.scaleTween?.stop();
    const targetScale = on ? 1.06 : 1;
    this.scaleTween = tween(this.node)
      .to(0.12, { scale: new Vec3(targetScale, targetScale, 1) })
      .start();
  }

  isHighlighted(): boolean {
    return this.highlighted;
  }
}
