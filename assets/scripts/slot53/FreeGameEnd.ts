// 免費遊戲結束結算卡：沿用報獎卡視覺與既有 fg_* PNG 資產（不新增圖源）
// 層級沿用 FREE_GAME_LAYERS 已合併順序（與報獎互斥顯示，不新增切細）
import { _decorator, Color, Component, Label, Layers, Node, Sprite, UIOpacity, UITransform, Vec3 } from 'cc';
import { FreeGameIntroController } from '../common/freeGameIntro';
import type { FreeGameIntroEvent, FreeGameIntroTimings } from '../common/freeGameIntro';
import {
  FG_END_AMOUNT_FONT,
  FG_END_AMOUNT_MAX_WIDTH,
  fitFreeGameEndAmountScale,
  formatSettlementAmount,
  freeGameEndStatsText,
  freeGameEndTimings,
  layoutFreeGameEndRows,
  settlementCountUpText,
} from '../common/freeGameEnd';
import { SPEED_PROFILES } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';
import { ReelView } from './ReelView';

const { ccclass, property } = _decorator;

export interface FreeGameEndShowOptions {
  totalWin: number;
  /** 後端欄位（若無／非法則統計列整列隱藏，禁止前端自算） */
  totalSpins?: unknown;
  maxMultiplier?: unknown;
  tier: SpeedTier;
  autoClose: boolean;
  /** 結算卡退出完成回呼（面板更新觸發，不影響視覺與互動） */
  onExit?: () => void;
  /** 結算 count-up 進行中回呼（音效滴答節流由音效層處理；0 不呼叫） */
  onCountUpTick?: () => void;
}

const CARD_ENTER_SCALE = 0.94;
const DISC_ROTATE_SPEED = 14; // 度／秒（待機固定速度）
const HINT_BREATH_SPEED = 2.6;
const HINT_BREATH_SCALE = 0.03;
const CARD_BREATH_SPEED = 2.2;
const CARD_BREATH_SCALE = 0.008;
// 掃光條在卡片內往返（含 18° 旋轉後外接寬 ±69.9 < 卡半寬 280），不露出卡片
const SWEEP_TRAVEL = 205;
const SWEEP_ANGLE = 18;

@ccclass('FreeGameEnd')
export class FreeGameEnd extends Component {
  @property(ReelView) reelView: ReelView | null = null;
  @property(Node) dimNode: Node | null = null;
  @property(Node) starDiscNode: Node | null = null;
  @property(Node) cardNode: Node | null = null;
  @property(Node) sweepNode: Node | null = null;
  @property(Node) eyebrowNode: Node | null = null;
  @property(Node) titleNode: Node | null = null;
  @property(Node) hintPill: Node | null = null;
  @property(Label) amountLabel: Label | null = null;
  @property(Label) statsLabel: Label | null = null;

  private ctrl = new FreeGameIntroController();
  private timings: FreeGameIntroTimings = freeGameEndTimings(null, 0, false);
  private ready = false;
  private bound = false;
  private cardOpacity: UIOpacity | null = null;
  private fxTime = 0;
  private totalWin = 0;
  private amountFitScale = 1;
  private exitCallback: (() => void) | null = null;
  private countUpTickCallback: (() => void) | null = null;
  private resolveShow: (() => void) | null = null;

  onLoad(): void {
    this.ensureReady();
  }

  onDestroy(): void {
    if (this.bound) {
      this.node.off(Node.EventType.TOUCH_END, this.handleTouch, this);
      this.bound = false;
    }
  }

  private ensureReady(): void {
    if (this.ready) {
      return;
    }
    this.ready = true;
    if (!this.bound) {
      this.bound = true;
      this.node.on(Node.EventType.TOUCH_END, this.handleTouch, this);
    }
    if (this.cardNode) {
      this.cardOpacity = this.cardNode.getComponent(UIOpacity) ?? this.cardNode.addComponent(UIOpacity);
    }
  }

  private handleTouch(): void {
    if (this.ctrl.isDialogActive()) {
      this.press();
    }
  }

  isDialogActive(): boolean {
    return this.ctrl.isDialogActive();
  }

  /** 點擊／空白鍵／跳過鈕同一入口（同幀只觸發一次） */
  press(): void {
    if (!this.ready || !this.ctrl.isDialogActive()) {
      return;
    }
    this.handleEvent(this.ctrl.press());
  }

  show(opts: FreeGameEndShowOptions): Promise<void> {
    this.ensureReady();
    this.fxTime = 0;
    this.timings = freeGameEndTimings(SPEED_PROFILES[opts.tier], opts.tier, opts.autoClose);
    this.totalWin = Number.isFinite(opts.totalWin) && opts.totalWin > 0 ? opts.totalWin : 0;
    this.exitCallback = opts.onExit ?? null;
    this.countUpTickCallback = opts.onCountUpTick ?? null;
    this.node.active = true;
    const center = this.boardCenterLocal();
    this.placeParts(center);
    this.applyCopy(opts);
    this.applyEnterStart();
    this.ctrl.start(this.timings);
    return new Promise((resolve) => {
      this.resolveShow = resolve;
    });
  }

  private boardCenterLocal(): Vec3 {
    const ui = this.node.getComponent(UITransform);
    const boardNode = this.reelView?.node ?? this.node;
    if (!ui) {
      return new Vec3(boardNode.position.x, boardNode.position.y, 0);
    }
    const local = ui.convertToNodeSpaceAR(boardNode.worldPosition);
    return new Vec3(local.x, local.y, 0);
  }

  private placeParts(center: Vec3): void {
    const parts = [this.cardNode, this.starDiscNode];
    for (const node of parts) {
      if (node) {
        node.setPosition(center);
      }
    }
    if (this.sweepNode) {
      this.sweepNode.setPosition(0, 0, 0);
      this.sweepNode.angle = SWEEP_ANGLE;
      this.sweepNode.active = false;
    }
  }

  private applyCopy(opts: FreeGameEndShowOptions): void {
    const statsText = freeGameEndStatsText(opts.totalSpins, opts.maxMultiplier);
    if (this.statsLabel) {
      this.statsLabel.node.active = statsText !== null;
      this.statsLabel.string = statsText ?? '';
    }
    const rows = layoutFreeGameEndRows(statsText !== null);
    const byName = new Map(rows.map((row) => [row.name, row]));
    const setPos = (node: Node | null, x: number, y: number): void => {
      if (node) {
        node.setPosition(x, y, 0);
        node.active = true;
      }
    };
    const eyebrow = byName.get('Eyebrow');
    const title = byName.get('Title');
    const amount = byName.get('AmountNumber');
    const stats = byName.get('StatsText');
    const hint = byName.get('HintPill');
    if (eyebrow) {
      setPos(this.eyebrowNode, eyebrow.x, eyebrow.y);
    }
    if (title) {
      setPos(this.titleNode, title.x, title.y);
    }
    if (amount && this.amountLabel) {
      this.amountLabel.node.setPosition(amount.x, amount.y, 0);
      this.amountLabel.node.active = true;
    }
    if (stats && statsText !== null && this.statsLabel) {
      this.statsLabel.node.setPosition(stats.x, stats.y, 0);
    }
    if (hint) {
      setPos(this.hintPill, hint.x, hint.y);
    }
    const finalText = formatSettlementAmount(this.totalWin);
    this.amountFitScale = fitFreeGameEndAmountScale(finalText, FG_END_AMOUNT_FONT, FG_END_AMOUNT_MAX_WIDTH);
    this.applyAmountScale();
    if (this.amountLabel) {
      this.amountLabel.string = settlementCountUpText(this.totalWin, 0);
    }
  }

  private applyAmountScale(): void {
    if (!this.amountLabel) {
      return;
    }
    const s = 0.5 * this.amountFitScale;
    this.amountLabel.node.setScale(s, s, 1);
  }

  private setAmountText(text: string): void {
    if (this.amountLabel) {
      this.amountLabel.string = text;
    }
  }

  private applyEnterStart(): void {
    if (this.dimNode) {
      this.setSpriteAlpha(this.dimNode, 0);
    }
    this.setCardAlpha(0);
    if (this.cardNode) {
      this.cardNode.setScale(CARD_ENTER_SCALE, CARD_ENTER_SCALE, 1);
    }
    if (this.starDiscNode) {
      this.setSpriteAlpha(this.starDiscNode, 0);
      this.starDiscNode.angle = 0;
    }
    if (this.sweepNode) {
      this.sweepNode.active = true;
      this.setSpriteAlpha(this.sweepNode, 0);
    }
    if (this.hintPill) {
      this.hintPill.active = true;
    }
  }

  update(dt: number): void {
    if (!this.ready || this.ctrl.phase === 'off') {
      return;
    }
    this.fxTime += dt;
    const ev = this.ctrl.tick(dt * 1000);
    this.handleEvent(ev);
    if (!this.ctrl.isDialogActive()) {
      return;
    }
    this.renderPhase();
  }

  private handleEvent(ev: FreeGameIntroEvent): void {
    if (ev === 'idle') {
      this.applyIdleVisual();
    } else if (ev === 'done') {
      this.finishShow();
    }
  }

  private applyIdleVisual(): void {
    if (this.dimNode) {
      this.setSpriteAlpha(this.dimNode, 1);
    }
    this.setCardAlpha(1);
    if (this.cardNode) {
      this.cardNode.setScale(1, 1, 1);
    }
    if (this.starDiscNode) {
      this.setSpriteAlpha(this.starDiscNode, 1);
    }
    if (this.sweepNode) {
      this.sweepNode.active = false;
    }
    if (this.hintPill) {
      this.hintPill.active = true;
    }
    // 入場／count-up 中點擊：立刻跳最終值落定待機
    this.setAmountText(formatSettlementAmount(this.totalWin));
    this.countUpTickCallback = null;
  }

  private renderPhase(): void {
    const phase = this.ctrl.phase;
    if (phase === 'enter') {
      const p = this.ctrl.progress;
      const eased = 1 - Math.pow(1 - p, 3);
      if (this.dimNode) {
        this.setSpriteAlpha(this.dimNode, eased);
      }
      this.setCardAlpha(eased);
      if (this.cardNode) {
        const s = CARD_ENTER_SCALE + (1 - CARD_ENTER_SCALE) * eased;
        this.cardNode.setScale(s, s, 1);
      }
      if (this.starDiscNode) {
        this.setSpriteAlpha(this.starDiscNode, eased);
      }
      this.renderSweep(p);
      this.setAmountText(settlementCountUpText(this.totalWin, p));
      if (this.totalWin > 0) {
        try {
          this.countUpTickCallback?.();
        } catch {
          // 音效回呼失敗不影響演出
        }
      }
      if (this.starDiscNode) {
        this.starDiscNode.angle = (this.fxTime * DISC_ROTATE_SPEED) % 360;
      }
      return;
    }
    if (phase === 'idle') {
      if (this.cardNode) {
        const s = 1 + Math.sin(this.fxTime * CARD_BREATH_SPEED) * CARD_BREATH_SCALE;
        this.cardNode.setScale(s, s, 1);
      }
      if (this.hintPill) {
        const s = 1 + Math.sin(this.fxTime * HINT_BREATH_SPEED) * HINT_BREATH_SCALE;
        this.hintPill.setScale(s, s, 1);
      }
      if (this.starDiscNode) {
        this.starDiscNode.angle = (this.fxTime * DISC_ROTATE_SPEED) % 360;
      }
      return;
    }
    if (phase === 'exit') {
      const fade = Math.min(1, this.ctrl.elapsedMs / Math.max(1, this.timings.exitFadeMs));
      const alpha = 1 - fade;
      if (this.dimNode) {
        this.setSpriteAlpha(this.dimNode, alpha);
      }
      this.setCardAlpha(alpha);
      if (this.starDiscNode) {
        this.setSpriteAlpha(this.starDiscNode, alpha);
        this.starDiscNode.angle = (this.fxTime * DISC_ROTATE_SPEED) % 360;
      }
    }
  }

  private renderSweep(p: number): void {
    const node = this.sweepNode;
    if (!node || !node.active) {
      return;
    }
    node.setPosition(-SWEEP_TRAVEL + SWEEP_TRAVEL * 2 * p, 0, 0);
    const alpha = Math.sin(Math.PI * p);
    this.setSpriteAlpha(node, alpha * 0.85);
  }

  private setCardAlpha(alpha: number): void {
    if (this.cardOpacity) {
      this.cardOpacity.opacity = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }
  }

  private setSpriteAlpha(node: Node, alpha: number): void {
    const sprite = node.getComponent(Sprite);
    if (!sprite) {
      return;
    }
    const a = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    sprite.color = new Color(255, 255, 255, a);
  }

  private finishShow(): void {
    if (this.sweepNode) {
      this.sweepNode.active = false;
    }
    if (this.hintPill) {
      this.hintPill.setScale(1, 1, 1);
    }
    if (this.cardNode) {
      this.cardNode.setScale(1, 1, 1);
    }
    this.node.active = false;
    this.countUpTickCallback = null;
    const exitCb = this.exitCallback;
    this.exitCallback = null;
    exitCb?.();
    const resolve = this.resolveShow;
    this.resolveShow = null;
    resolve?.();
  }
}
