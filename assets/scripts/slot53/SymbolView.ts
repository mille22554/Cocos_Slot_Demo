// 單一符號格視覺（prefab 參照）：無文字圖示、MONEY 金額；高亮框由 ReelView 特效層管理
import { _decorator, Color, Component, Label, Node, Sprite, Vec3, tween } from 'cc';
import type { SpriteFrame, Tween } from 'cc';
import type { Cell } from '../server/types';
import { DEFAULT_BET } from '../common/slot53Config';
import { formatAmount } from '../common/uiKit';

const { ccclass, property } = _decorator;

// 非中獎符號壓暗用的乘色（明顯變暗但保留輪廓）
const DIM_COLOR = new Color(60, 64, 80, 255);
// 中獎符號脈動：150×1.04＝156，仍小於格距 158，相鄰中獎格不重疊
const PULSE_SCALE = 1.04;
const PULSE_UP_SEC = 0.38;
const PULSE_DOWN_SEC = 0.38;
const HIGHLIGHT_FADE_SEC = 0.1;
// 縮小上移版面：MONEY 金額、WILD／SCATTER 文字標籤需留在圖示下方不重疊；其餘符號維持 1.0 置中
const SHRUNK_ICON_SCALE = 0.78;
const SHRUNK_ICON_Y = 17;

@ccclass('SymbolView')
export class SymbolView extends Component {
  @property(Sprite) icon: Sprite | null = null;
  @property(Label) amountLabel: Label | null = null;
  @property(Label) specialLabel: Label | null = null;

  private highlighted = false;
  private dimmed = false;
  private currentCell: Cell | null = null;
  private scaleTween: Tween<Node> | null = null;
  private baseIconColor: Color | null = null;
  private baseAmountColor: Color | null = null;
  private baseSpecialColor: Color | null = null;

  onLoad(): void {
    this.highlighted = false;
    this.dimmed = false;
    this.node.setScale(1, 1, 1);
    this.captureBaseColors();
  }

  /** 設定符號格內容；bet 只用在 MONEY 換算顯示金額（預設 DEFAULT_BET） */
  setSymbol(cell: Cell, spriteFrame: SpriteFrame | null, bet: number = DEFAULT_BET): void {
    // 物件池重用：舊符號的放大 tween／高亮／壓暗狀態不可殘留到新符號
    this.resetVisualState();
    this.currentCell = cell;
    const hasTextLabel = cell.symbol === 'WILD' || cell.symbol === 'SCATTER';
    if (this.icon) {
      this.icon.spriteFrame = spriteFrame;
      // 池重用時每次依符號重設圖示 scale / position（MONEY／WILD／SCATTER 縮小上移，其他符號回到 1.0 置中）
      const isMoney = cell.symbol === 'MONEY';
      const shrinkIcon = isMoney || hasTextLabel;
      const iconScale = shrinkIcon ? SHRUNK_ICON_SCALE : 1;
      this.icon.node.setScale(iconScale, iconScale, 1);
      this.icon.node.setPosition(0, shrinkIcon ? SHRUNK_ICON_Y : 0, 0);
    }

    if (this.amountLabel) {
      const mult = cell.moneyMultiplier;
      // 轉動中的隨機 MONEY 沒有金額倍數（moneyMultiplier 未定義）→ 只顯示圖示、不顯示假金額
      const showAmount = cell.symbol === 'MONEY' && typeof mult === 'number' && Number.isFinite(mult);
      if (showAmount) {
        this.amountLabel.node.active = true;
        this.amountLabel.string = formatAmount(bet * mult);
      } else {
        this.amountLabel.node.active = false;
        this.amountLabel.string = '';
      }
    }

    if (this.specialLabel) {
      // 只有 WILD／SCATTER 顯示文字；pool 重用時其他符號（含 MONEY）必須隱藏並清空殘留字串
      this.specialLabel.node.active = hasTextLabel;
      this.specialLabel.string = hasTextLabel ? cell.symbol : '';
    }
  }

  /** 目前顯示的格資料（起轉時用來保留可見列內容） */
  getCell(): Cell | null {
    return this.currentCell;
  }

  private captureBaseColors(): void {
    if (!this.baseIconColor && this.icon) {
      this.baseIconColor = this.icon.color.clone();
    }
    if (!this.baseAmountColor && this.amountLabel) {
      this.baseAmountColor = this.amountLabel.color.clone();
    }
    if (!this.baseSpecialColor && this.specialLabel) {
      this.baseSpecialColor = this.specialLabel.color.clone();
    }
  }

  private resetVisualState(): void {
    this.scaleTween?.stop();
    this.scaleTween = null;
    this.highlighted = false;
    this.node.setScale(1, 1, 1);
    this.applyDim(false);
  }

  /** 中獎符號：保持原亮度（不壓暗）並輕微放大脈動；無矩形高亮框 */
  setHighlight(on: boolean): void {
    if (this.highlighted === on) {
      return;
    }
    this.highlighted = on;
    this.scaleTween?.stop();
    this.scaleTween = null;
    if (on) {
      this.node.setScale(1, 1, 1);
      this.scaleTween = tween(this.node)
        .repeatForever(
          tween()
            .to(PULSE_UP_SEC, { scale: new Vec3(PULSE_SCALE, PULSE_SCALE, 1) })
            .to(PULSE_DOWN_SEC, { scale: new Vec3(1, 1, 1) }),
        )
        .start();
    } else {
      this.scaleTween = tween(this.node)
        .to(HIGHLIGHT_FADE_SEC, { scale: new Vec3(1, 1, 1) })
        .call(() => {
          this.scaleTween = null;
        })
        .start();
    }
  }

  /** 逐線輪播時把非該線符號壓暗；off 立即還原原色 */
  setDimmed(on: boolean): void {
    if (this.dimmed === on) {
      return;
    }
    this.applyDim(on);
  }

  private applyDim(on: boolean): void {
    this.dimmed = on;
    this.captureBaseColors();
    if (this.icon) {
      this.icon.color = on ? DIM_COLOR : this.baseIconColor ?? Color.WHITE;
    }
    if (this.amountLabel) {
      this.amountLabel.color = on ? DIM_COLOR : this.baseAmountColor ?? Color.WHITE;
    }
    if (this.specialLabel) {
      this.specialLabel.color = on ? DIM_COLOR : this.baseSpecialColor ?? Color.WHITE;
    }
  }

  isHighlighted(): boolean {
    return this.highlighted;
  }
}
