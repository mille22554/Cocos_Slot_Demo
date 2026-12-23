// 單一符號格視覺（prefab 參照）：無文字圖示、MONEY 金額；高亮框由 ReelView 特效層管理
import { _decorator, Component, Label, Node, Sprite, Vec3, tween } from 'cc';
import type { SpriteFrame, Tween } from 'cc';
import type { Cell } from '../server/types';
import { DEFAULT_BET } from '../common/slot53Config';
import { formatAmount } from '../common/uiKit';

const { ccclass, property } = _decorator;

@ccclass('SymbolView')
export class SymbolView extends Component {
  @property(Sprite) icon: Sprite | null = null;
  @property(Label) amountLabel: Label | null = null;

  private highlighted = false;
  private scaleTween: Tween<Node> | null = null;

  onLoad(): void {
    this.highlighted = false;
    this.node.setScale(1, 1, 1);
  }

  /** 設定符號格內容；bet 只用在 MONEY 換算顯示金額（預設 DEFAULT_BET） */
  setSymbol(cell: Cell, spriteFrame: SpriteFrame | null, bet: number = DEFAULT_BET): void {
    // 物件池重用：舊符號的放大 tween／高亮狀態不可殘留到新符號
    this.resetHighlight();
    if (this.icon) {
      this.icon.spriteFrame = spriteFrame;
    }

    if (this.amountLabel) {
      const mult = cell.moneyMultiplier;
      // 轉動中的隨機 MONEY 沒有金額倍數（moneyMultiplier 未定義）→ 只顯示圖示、不顯示假金額
      if (cell.symbol === 'MONEY' && typeof mult === 'number' && Number.isFinite(mult)) {
        this.amountLabel.node.active = true;
        this.amountLabel.string = formatAmount(bet * mult);
      } else {
        this.amountLabel.node.active = false;
        this.amountLabel.string = '';
      }
    }
  }

  private resetHighlight(): void {
    this.scaleTween?.stop();
    this.scaleTween = null;
    this.highlighted = false;
    this.node.setScale(1, 1, 1);
  }

  /** 高亮時符號放大（發光框由 ReelView 的 Mask 外特效層顯示） */
  setHighlight(on: boolean): void {
    if (this.highlighted === on) {
      return;
    }
    this.highlighted = on;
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
