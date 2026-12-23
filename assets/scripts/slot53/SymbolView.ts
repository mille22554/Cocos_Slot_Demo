// 單一符號格視覺：圓角底色 + 大標籤 + 名稱小字；可替換美術素材時只需改這支
import { _decorator, Component, Graphics, Vec3, tween } from 'cc';
import type { Label, Node, Tween } from 'cc';
import type { Cell } from '../server/types';
import { DEFAULT_BET, SYMBOL_LABELS } from '../common/slot53Config';
import { SYMBOL_COLORS, THEME } from '../common/theme';
import { createLabel, createUiNode, drawRoundRect, formatAmount, hexColor } from '../common/uiKit';

const { ccclass } = _decorator;

@ccclass('SymbolView')
export class SymbolView extends Component {
  private bg!: Graphics;
  private highlightNode!: Node;
  private highlightGraphics!: Graphics;
  private bigLabel!: Label;
  private smallLabel!: Label;
  private cellSize = 150;
  private highlighted = false;
  private scaleTween: Tween<Node> | null = null;

  build(cellSize: number): void {
    this.cellSize = cellSize;
    this.bg = this.node.getComponent(Graphics) ?? this.node.addComponent(Graphics);

    // 高亮層（外框發光），置於底色之上、文字之下
    this.highlightNode = createUiNode('Highlight', this.node, cellSize, cellSize, 0, 0);
    this.highlightGraphics = this.highlightNode.addComponent(Graphics);
    this.highlightGraphics.lineWidth = 6;
    this.highlightGraphics.strokeColor = hexColor(THEME.highlightBorder);
    this.highlightGraphics.roundRect(-cellSize / 2 + 4, -cellSize / 2 + 4, cellSize - 8, cellSize - 8, 20);
    this.highlightGraphics.stroke();
    this.highlightNode.active = false;

    this.bigLabel = createLabel(this.node, '', {
      name: 'BigLabel',
      fontSize: 26,
      lineHeight: 32,
      color: THEME.textPrimary,
      width: cellSize - 18,
      height: 44,
      x: 0,
      y: 12,
      align: 'center',
      valign: 'center',
    });
    this.smallLabel = createLabel(this.node, '', {
      name: 'SmallLabel',
      fontSize: 16,
      lineHeight: 20,
      color: THEME.textPrimary,
      width: cellSize - 18,
      height: 24,
      x: 0,
      y: -40,
      align: 'center',
      valign: 'center',
    });
  }

  /** 設定符號格內容；bet 只用在 MONEY 換算顯示金額（預設 DEFAULT_BET） */
  setSymbol(cell: Cell, bet: number = DEFAULT_BET): void {
    const palette = SYMBOL_COLORS[cell.symbol];
    let borderWidth = 2;
    if (cell.symbol === 'WILD' || cell.symbol === 'SCATTER') {
      borderWidth = 5;
    } else if (cell.symbol === 'MONEY') {
      borderWidth = 4;
    }
    drawRoundRect(this.bg, this.cellSize, this.cellSize, 20, palette.fill, palette.border, borderWidth);

    if (cell.symbol === 'MONEY') {
      const amount = bet * (cell.moneyMultiplier ?? 1);
      this.bigLabel.string = formatAmount(amount);
      this.bigLabel.fontSize = 34;
      this.bigLabel.lineHeight = 40;
      this.smallLabel.string = SYMBOL_LABELS.MONEY;
    } else if (cell.symbol === 'WILD' || cell.symbol === 'SCATTER') {
      this.bigLabel.string = cell.symbol;
      this.bigLabel.fontSize = cell.symbol.length > 6 ? 20 : 26;
      this.bigLabel.lineHeight = 32;
      this.smallLabel.string = SYMBOL_LABELS[cell.symbol];
    } else {
      this.bigLabel.string = cell.symbol;
      this.bigLabel.fontSize = 26;
      this.bigLabel.lineHeight = 32;
      this.smallLabel.string = SYMBOL_LABELS[cell.symbol];
    }
    this.bigLabel.color = hexColor(palette.text);
    this.smallLabel.color = hexColor(palette.text, 225);
  }

  /** 高亮相關（本步為靜態效果：放大 + 發光邊框；步驟 3 演出沿用） */
  setHighlight(on: boolean): void {
    if (this.highlighted === on) {
      return;
    }
    this.highlighted = on;
    this.highlightNode.active = on;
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
