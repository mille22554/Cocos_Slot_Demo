// 單一符號格視覺（prefab 參照）：無文字圖示、MONEY 金額；高亮框由 ReelView 特效層管理
import { _decorator, Color, Component, Label, Node, Sorting2D, Sprite, SpriteFrame, UITransform, Vec3, tween } from 'cc';
import type { Tween } from 'cc';
import type { Cell } from '../server/types';
import { DEFAULT_BET } from '../common/slot53Config';
import { FREE_GAME_LAYERS } from '../common/freeGameIntro';
import { formatAmount } from '../common/uiKit';

const { ccclass, property } = _decorator;

// 非中獎符號壓暗用的乘色（明顯變暗但保留輪廓）
const DIM_COLOR = new Color(60, 64, 80, 255);
// 期待聚光燈壓暗（強階：最後一個未停欄位時再暗一階，只改明暗不改文字樣式）
const ANTICIPATION_DIM_STRONG_COLOR = new Color(34, 38, 52, 255);
// 中獎符號脈動：150×1.04＝156，仍小於格距 158，相鄰中獎格不重疊
const PULSE_SCALE = 1.04;
const PULSE_UP_SEC = 0.38;
const PULSE_DOWN_SEC = 0.38;
const HIGHLIGHT_FADE_SEC = 0.1;
// 期待聚光燈：已停 SCATTER 高亮脈動（強階 ≤1.08，SCATTER 圖示 0.78 縮小後不超出欄位範圍）
const ANTICIPATION_PULSE_SCALE = 1.05;
const ANTICIPATION_PULSE_STRONG_SCALE = 1.08;
const ANTICIPATION_PULSE_UP_SEC = 0.32;
const ANTICIPATION_PULSE_DOWN_SEC = 0.32;
const ANTICIPATION_PULSE_FADE_SEC = 0.2;
// 期待通道聚焦欄符號中心微縮 5%（4–6% 規格內；取消急停時硬復原）
const ANTICIPATION_SHRINK_SCALE = 0.95;
const ANTICIPATION_SHRINK_SEC = 0.22;
// 已停 SCATTER 疊在引力連線（208）之上、雙軌光束（270）之下
const ELEVATED_ICON_SORTING_ORDER = 220;
const ELEVATED_LABEL_SORTING_ORDER = 222;
// 集滿第 3 顆的單顆閃光（短促放大回彈，維持 ≤1.08）
const FLASH_UP_SEC = 0.1;
const FLASH_DOWN_SEC = 0.18;
const FLASH_SCALE = 1.08;
// 縮小上移版面：MONEY 金額、WILD／SCATTER 文字標籤需留在圖示下方不重疊；其餘符號維持 1.0 置中
const SHRUNK_ICON_SCALE = 0.78;
const SHRUNK_ICON_Y = 17;

export type AnticipationDimLevel = 0 | 1 | 2;
type ScaleOwner = 'none' | 'highlight' | 'pulse' | 'flash' | 'shrink';

@ccclass('SymbolView')
export class SymbolView extends Component {
  @property(Sprite) icon: Sprite | null = null;
  @property(Label) amountLabel: Label | null = null;
  @property(Label) specialLabel: Label | null = null;
  /** 免費遊戲報獎：命中 SCATTER 外暈（複用既有光暈 PNG fx_particle_cyan） */
  @property(SpriteFrame) rewardGlowFrame: SpriteFrame | null = null;

  private highlighted = false;
  private dimmed = false;
  private anticipationDim: AnticipationDimLevel = 0;
  private anticipationPulse = false;
  private anticipationPulseStrong = false;
  private anticipationShrunk = false;
  private elevated = false;
  /** 免費遊戲報獎：命中 SCATTER 提升到暗角之上（卡片之下） */
  private rewardElevated = false;
  private rewardGlowNode: Node | null = null;
  private rewardGlowSprite: Sprite | null = null;
  private iconSorting: Sorting2D | null = null;
  private labelSorting: Sorting2D | null = null;
  private iconBaseSortingOrder = 200;
  private labelBaseSortingOrder = 300;
  private currentCell: Cell | null = null;
  private scaleTween: Tween<Node> | null = null;
  private scaleOwner: ScaleOwner = 'none';
  private baseIconColor: Color | null = null;
  private baseAmountColor: Color | null = null;
  private baseSpecialColor: Color | null = null;

  onLoad(): void {
    this.highlighted = false;
    this.dimmed = false;
    this.anticipationDim = 0;
    this.anticipationPulse = false;
    this.anticipationPulseStrong = false;
    this.anticipationShrunk = false;
    this.elevated = false;
    this.rewardElevated = false;
    this.captureSortingTargets();
    this.node.setScale(1, 1, 1);
    this.captureBaseColors();
  }

  onDestroy(): void {
    this.stopScaleTween();
  }

  /** 設定符號格內容；bet 只用在 MONEY 換算顯示金額（預設 DEFAULT_BET） */
  setSymbol(cell: Cell, spriteFrame: SpriteFrame | null, bet: number = DEFAULT_BET): void {
    // 物件池重用：舊符號的放大 tween／高亮／壓暗／期待脈動狀態不可殘留到新符號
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

  /** 急停立即落位：停止殘留縮放 tween 並清除高亮／壓暗／期待狀態（保留目前格資料） */
  clearTransientState(): void {
    this.resetVisualState();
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

  private stopScaleTween(): void {
    this.scaleTween?.stop();
    this.scaleTween = null;
    this.scaleOwner = 'none';
  }

  private captureSortingTargets(): void {
    if (!this.iconSorting && this.icon) {
      this.iconSorting = this.icon.node.getComponent(Sorting2D);
      if (this.iconSorting) {
        this.iconBaseSortingOrder = this.iconSorting.sortingOrder;
      }
    }
    if (!this.labelSorting && this.specialLabel) {
      this.labelSorting = this.specialLabel.node.getComponent(Sorting2D);
      if (this.labelSorting) {
        this.labelBaseSortingOrder = this.labelSorting.sortingOrder;
      }
    }
  }

  private applySortingElevation(): void {
    const iconOrder = this.rewardElevated
      ? FREE_GAME_LAYERS.scatter
      : this.elevated
        ? ELEVATED_ICON_SORTING_ORDER
        : this.iconBaseSortingOrder;
    const labelOrder = this.rewardElevated
      ? FREE_GAME_LAYERS.scatterLabel
      : this.elevated
        ? ELEVATED_LABEL_SORTING_ORDER
        : this.labelBaseSortingOrder;
    if (this.iconSorting) {
      this.iconSorting.sortingOrder = iconOrder;
    }
    if (this.labelSorting) {
      this.labelSorting.sortingOrder = labelOrder;
    }
  }

  /** 免費遊戲報獎：命中 SCATTER 提升到暗角之上、星軌／卡片之下，並統一加上外暈 */
  setRewardElevated(on: boolean): void {
    if (this.rewardElevated === on) {
      return;
    }
    this.captureSortingTargets();
    this.rewardElevated = on;
    this.applySortingElevation();
    this.applyRewardGlow();
  }

  private resetVisualState(): void {
    this.stopScaleTween();
    this.highlighted = false;
    this.dimmed = false;
    this.anticipationDim = 0;
    this.anticipationPulse = false;
    this.anticipationPulseStrong = false;
    this.anticipationShrunk = false;
    if (this.elevated || this.rewardElevated) {
      this.elevated = false;
      this.rewardElevated = false;
      this.applySortingElevation();
    }
    this.applyRewardGlow();
    this.node.setScale(1, 1, 1);
    this.applyColors();
  }

  /** 命中 SCATTER 外暈：複用既有光暈 PNG 的子節點（140×140 含脈動 1.04 仍 < 欄寬 150 不被 Mask 裁切） */
  private ensureRewardGlow(): void {
    if (this.rewardGlowNode || !this.rewardGlowFrame) {
      return;
    }
    const node = new Node('RewardGlow');
    node.layer = this.node.layer;
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(0.5, 0.5);
    ui.setContentSize(140, 140);
    const sprite = node.addComponent(Sprite);
    sprite.type = Sprite.Type.SIMPLE;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = this.rewardGlowFrame;
    sprite.color = new Color(255, 255, 255, 220);
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = FREE_GAME_LAYERS.scatterGlow;
    node.setPosition(0, SHRUNK_ICON_Y, 0);
    node.active = false;
    this.node.addChild(node);
    this.rewardGlowNode = node;
    this.rewardGlowSprite = sprite;
  }

  private applyRewardGlow(): void {
    this.ensureRewardGlow();
    if (this.rewardGlowNode) {
      this.rewardGlowNode.active = this.rewardElevated;
    }
    if (this.rewardGlowSprite) {
      this.rewardGlowSprite.color = new Color(255, 255, 255, this.rewardElevated ? 220 : 0);
    }
  }

  /** 中獎符號：保持原亮度（不壓暗）並輕微放大脈動；無矩形高亮框 */
  setHighlight(on: boolean): void {
    if (this.highlighted === on) {
      return;
    }
    this.highlighted = on;
    if (on) {
      this.stopScaleTween();
      this.anticipationPulse = false;
      this.anticipationPulseStrong = false;
      this.anticipationShrunk = false;
      this.node.setScale(1, 1, 1);
      this.scaleOwner = 'highlight';
      this.scaleTween = tween(this.node)
        .repeatForever(
          tween()
            .to(PULSE_UP_SEC, { scale: new Vec3(PULSE_SCALE, PULSE_SCALE, 1) })
            .to(PULSE_DOWN_SEC, { scale: new Vec3(1, 1, 1) }),
        )
        .start();
    } else if (this.scaleOwner === 'highlight') {
      this.stopScaleTween();
      this.scaleOwner = 'highlight';
      this.scaleTween = tween(this.node)
        .to(HIGHLIGHT_FADE_SEC, { scale: new Vec3(1, 1, 1) })
        .call(() => {
          this.scaleTween = null;
          this.scaleOwner = 'none';
        })
        .start();
    }
  }

  /** 逐線輪播時把非該線符號壓暗；off 立即還原原色 */
  setDimmed(on: boolean): void {
    if (this.dimmed === on) {
      return;
    }
    this.dimmed = on;
    this.applyColors();
  }

  /** 期待聚光燈壓暗：0 不壓暗、1 一般（與中獎壓暗同階）、2 強階（最後一個未停欄位） */
  setAnticipationDim(level: AnticipationDimLevel): void {
    if (this.anticipationDim === level) {
      return;
    }
    this.anticipationDim = level;
    this.applyColors();
  }

  /** 期待聚光燈：已停 SCATTER 高亮脈動；off 時平滑回到 1.0（instant 急停立即清除） */
  setAnticipationPulse(on: boolean, strong = false, instant = false): void {
    if (on) {
      if (this.anticipationPulse && this.anticipationPulseStrong === strong && this.scaleOwner === 'pulse') {
        return;
      }
      this.stopScaleTween();
      this.highlighted = false;
      this.anticipationShrunk = false;
      this.anticipationPulse = true;
      this.anticipationPulseStrong = strong;
      const target = strong ? ANTICIPATION_PULSE_STRONG_SCALE : ANTICIPATION_PULSE_SCALE;
      this.node.setScale(1, 1, 1);
      this.scaleOwner = 'pulse';
      this.scaleTween = tween(this.node)
        .repeatForever(
          tween()
            .to(ANTICIPATION_PULSE_UP_SEC, { scale: new Vec3(target, target, 1) })
            .to(ANTICIPATION_PULSE_DOWN_SEC, { scale: new Vec3(1, 1, 1) }),
        )
        .start();
      return;
    }
    if (instant) {
      this.anticipationPulse = false;
      this.anticipationPulseStrong = false;
      if (this.scaleOwner === 'pulse' || this.scaleOwner === 'flash') {
        this.stopScaleTween();
        this.node.setScale(1, 1, 1);
      }
      return;
    }
    if (!this.anticipationPulse) {
      return;
    }
    this.anticipationPulse = false;
    this.anticipationPulseStrong = false;
    if (this.scaleOwner !== 'pulse') {
      return;
    }
    this.stopScaleTween();
    if (!this.node.isValid) {
      this.node.setScale(1, 1, 1);
      return;
    }
    this.scaleOwner = 'pulse';
    this.scaleTween = tween(this.node)
      .to(ANTICIPATION_PULSE_FADE_SEC, { scale: new Vec3(1, 1, 1) })
      .call(() => {
        this.scaleTween = null;
        this.scaleOwner = 'none';
      })
      .start();
  }

  /** 期待通道聚焦欄：符號中心平滑微縮 5%；取消／急停 instant 立即硬復原 */
  setAnticipationShrink(on: boolean, instant = false): void {
    const target = on ? ANTICIPATION_SHRINK_SCALE : 1;
    if (this.anticipationShrunk === on) {
      if (instant && this.scaleOwner === 'shrink') {
        this.stopScaleTween();
        this.node.setScale(target, target, 1);
      }
      return;
    }
    this.anticipationShrunk = on;
    if (this.anticipationPulse || this.highlighted || this.scaleOwner === 'flash') {
      return;
    }
    this.stopScaleTween();
    if (instant || !this.node.isValid) {
      this.node.setScale(target, target, 1);
      return;
    }
    this.scaleOwner = 'shrink';
    this.scaleTween = tween(this.node)
      .to(ANTICIPATION_SHRINK_SEC, { scale: new Vec3(target, target, 1) })
      .call(() => {
        this.scaleTween = null;
        this.scaleOwner = 'none';
      })
      .start();
  }

  /** 已停 SCATTER 在期待期間提升排序：疊在引力連線之上、雙軌光束之下 */
  setAnticipationElevated(on: boolean): void {
    if (this.elevated === on) {
      return;
    }
    this.captureSortingTargets();
    this.elevated = on;
    this.applySortingElevation();
  }

  /** 集滿第 3 顆的單顆閃光（短促放大回彈） */
  flashScatter(): void {
    this.stopScaleTween();
    this.highlighted = false;
    this.anticipationPulse = false;
    this.anticipationPulseStrong = false;
    this.anticipationShrunk = false;
    this.node.setScale(1, 1, 1);
    this.scaleOwner = 'flash';
    this.scaleTween = tween(this.node)
      .to(FLASH_UP_SEC, { scale: new Vec3(FLASH_SCALE, FLASH_SCALE, 1) })
      .to(FLASH_DOWN_SEC, { scale: new Vec3(1, 1, 1) })
      .call(() => {
        this.scaleTween = null;
        this.scaleOwner = 'none';
      })
      .start();
  }

  private applyColors(): void {
    this.captureBaseColors();
    let dimColor: Color | null = null;
    if (this.dimmed) {
      dimColor = DIM_COLOR;
    } else if (this.anticipationDim === 2) {
      dimColor = ANTICIPATION_DIM_STRONG_COLOR;
    } else if (this.anticipationDim === 1) {
      dimColor = DIM_COLOR;
    }
    // 只改明暗乘色，不動金額數值或文字字樣
    if (this.icon) {
      this.icon.color = dimColor ?? this.baseIconColor ?? Color.WHITE;
    }
    if (this.amountLabel) {
      this.amountLabel.color = dimColor ?? this.baseAmountColor ?? Color.WHITE;
    }
    if (this.specialLabel) {
      this.specialLabel.color = dimColor ?? this.baseSpecialColor ?? Color.WHITE;
    }
  }

  isHighlighted(): boolean {
    return this.highlighted;
  }
}
