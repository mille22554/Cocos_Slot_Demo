// 免費遊戲報獎宣告卡／再觸發輕量橫幅：全 PNG Sprite（不用 Graphics）
// 層級：盤面與一般符號 → 暗角 → 高亮 SCATTER 脈動 → 星軌 → 星盤 → 宣告卡 → 掃光／星塵／飛入金點
import {
  _decorator,
  Color,
  Component,
  Label,
  Layers,
  Node,
  Sorting2D,
  Sprite,
  SpriteFrame,
  UIOpacity,
  UITransform,
  Vec3,
} from 'cc';
import {
  FREE_GAME_LAYERS,
  FreeGameIntroController,
  buildFreeGameTrails,
  freeGameIntroTimings,
  freeGamePayoutPillText,
  freeGameRetriggerText,
} from '../common/freeGameIntro';
import type { FreeGameIntroEvent, FreeGameIntroTimings } from '../common/freeGameIntro';
import { BOARD_COLUMNS } from '../common/slot53Config';
import { SPEED_PROFILES } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';
import { FreeGamePanel } from './FreeGamePanel';
import { REEL_PITCH, ReelView } from './ReelView';

const { ccclass, property } = _decorator;

export interface FreeGameIntroShowOptions {
  remaining: number;
  /** 後端 scatterWin（純 SCATTER 派彩）；undefined／0 隱藏膠囊，絕不以 totalWin 頂替 */
  scatterWin: number | undefined;
  scatterCells: readonly (readonly [number, number])[];
  tier: SpeedTier;
  autoClose: boolean;
  /** 退場金點抵達剩餘次數格的回呼（面板更新觸發；不影響視覺與互動） */
  onGoldDotArrived?: () => void;
  /** 報獎卡彈出時回呼（音效旁路；不影響視覺與互動） */
  onCardShown?: () => void;
}

interface DustSeed {
  node: Node;
  sprite: Sprite;
  baseX: number;
  baseY: number;
  speed: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  size: number;
}

interface DotSeed {
  node: Node;
  sprite: Sprite;
  startX: number;
  startY: number;
}

const CARD_ENTER_SCALE = 0.94;
const DISC_ROTATE_SPEED = 14; // 度／秒（待機固定速度）
const HINT_BREATH_SPEED = 2.6;
const HINT_BREATH_SCALE = 0.03;
const CARD_BREATH_SPEED = 2.2;
const CARD_BREATH_SCALE = 0.008;
const DUST_COUNT = 8;
const DOT_COUNT = 5;
const DOT_STAGGER_RATIO = 0.3;
const TRAIL_ALPHA = 1; // 星軌透明度：卡片外緣到各 SCATTER 段清楚可見

@ccclass('FreeGameIntro')
export class FreeGameIntro extends Component {
  @property(ReelView) reelView: ReelView | null = null;
  @property(FreeGamePanel) freeGamePanel: FreeGamePanel | null = null;
  @property(Node) dimNode: Node | null = null;
  @property(Node) trailsRoot: Node | null = null;
  @property(Node) starDiscNode: Node | null = null;
  @property(Node) cardNode: Node | null = null;
  @property(Node) sweepNode: Node | null = null;
  @property(Node) stardustRoot: Node | null = null;
  @property(Node) goldDotsRoot: Node | null = null;
  @property(Node) payoutPill: Node | null = null;
  @property(Node) hintPill: Node | null = null;
  @property(Node) retriggerBanner: Node | null = null;
  @property(Label) countLabel: Label | null = null;
  @property(Label) payoutLabel: Label | null = null;
  @property(Label) retriggerLabel: Label | null = null;
  @property(SpriteFrame) trailFrame: SpriteFrame | null = null;
  @property(SpriteFrame) stardustFrame: SpriteFrame | null = null;
  @property(SpriteFrame) goldDotFrame: SpriteFrame | null = null;

  private ctrl = new FreeGameIntroController();
  private timings: FreeGameIntroTimings = freeGameIntroTimings(null, 0, false);
  private ready = false;
  private bound = false;
  private cardOpacity: UIOpacity | null = null;
  private retriggerOpacity: UIOpacity | null = null;
  private fxTime = 0;
  private exitStarted = false;
  private dotArrived = false;
  private goldDotCallback: (() => void) | null = null;
  private resolveShow: (() => void) | null = null;
  private resolveRetrigger: (() => void) | null = null;
  private trailNodes: Node[] = [];
  private dustSeeds: DustSeed[] = [];
  private dotSeeds: DotSeed[] = [];
  private dotTarget = new Vec3(0, 0, 0);

  onLoad(): void {
    this.ensureReady();
  }

  onDestroy(): void {
    if (this.bound) {
      this.node.off(Node.EventType.TOUCH_END, this.handleTouch, this);
      this.bound = false;
    }
    this.clearPools();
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
    if (this.retriggerBanner) {
      this.retriggerOpacity =
        this.retriggerBanner.getComponent(UIOpacity) ?? this.retriggerBanner.addComponent(UIOpacity);
    }
  }

  private handleTouch(): void {
    if (this.ctrl.isRetriggerActive() || !this.ctrl.isDialogActive()) {
      return;
    }
    this.press();
  }

  isDialogActive(): boolean {
    return this.ctrl.isDialogActive();
  }

  isRetriggerActive(): boolean {
    return this.ctrl.isRetriggerActive();
  }

  isActive(): boolean {
    return this.ctrl.phase !== 'off';
  }

  /** 點擊／空白鍵／跳過鈕／全畫面點擊層的共同入口（同幀只會觸發一次） */
  press(): void {
    if (!this.ready || !this.ctrl.isDialogActive()) {
      return;
    }
    this.handleEvent(this.ctrl.press());
  }

  show(opts: FreeGameIntroShowOptions): Promise<void> {
    this.ensureReady();
    this.clearPools();
    this.exitStarted = false;
    this.dotArrived = false;
    this.fxTime = 0;
    this.timings = freeGameIntroTimings(SPEED_PROFILES[opts.tier], opts.tier, opts.autoClose);
    this.goldDotCallback = opts.onGoldDotArrived ?? null;
    this.node.active = true;
    this.resetSubPartsForDialog();
    const center = this.boardCenterLocal();
    this.placeDialogParts(center);
    this.applyCopy(opts);
    this.reelView?.presentFreeGameScatters(opts.scatterCells);
    this.spawnTrails(opts.scatterCells);
    this.spawnDust(center);
    this.applyEnterStart();
    this.ctrl.start(this.timings);
    try {
      opts.onCardShown?.();
    } catch {
      // 音效回呼失敗不影響演出
    }
    return new Promise((resolve) => {
      this.resolveShow = resolve;
    });
  }

  showRetrigger(remaining: number, tier: SpeedTier): Promise<void> {
    this.ensureReady();
    this.clearPools();
    this.goldDotCallback = null;
    this.timings = freeGameIntroTimings(SPEED_PROFILES[tier], tier, false);
    this.node.active = true;
    this.resetSubPartsForDialog();
    this.hideDialogParts();
    if (this.retriggerBanner) {
      const center = this.boardCenterLocal();
      this.retriggerBanner.active = true;
      this.retriggerBanner.setPosition(center);
    }
    if (this.retriggerLabel) {
      this.retriggerLabel.string = freeGameRetriggerText(remaining);
    }
    if (this.retriggerOpacity) {
      this.retriggerOpacity.opacity = 0;
    }
    this.fxTime = 0;
    this.ctrl.startRetrigger(this.timings.retriggerMs);
    return new Promise((resolve) => {
      this.resolveRetrigger = resolve;
    });
  }

  private resetSubPartsForDialog(): void {
    if (this.dimNode) {
      this.dimNode.active = true;
    }
    if (this.trailsRoot) {
      this.trailsRoot.active = true;
    }
    if (this.starDiscNode) {
      this.starDiscNode.active = true;
    }
    if (this.cardNode) {
      this.cardNode.active = true;
    }
    if (this.stardustRoot) {
      this.stardustRoot.active = true;
    }
    if (this.goldDotsRoot) {
      this.goldDotsRoot.active = true;
    }
    if (this.sweepNode) {
      this.sweepNode.active = false;
    }
    if (this.hintPill) {
      this.hintPill.active = true;
    }
    if (this.retriggerBanner) {
      this.retriggerBanner.active = false;
    }
  }

  private hideDialogParts(): void {
    const hide = [this.dimNode, this.trailsRoot, this.starDiscNode, this.cardNode, this.stardustRoot, this.goldDotsRoot, this.sweepNode];
    for (const node of hide) {
      if (node) {
        node.active = false;
      }
    }
  }

  /** 對齊 5×3 盤面框中央：由盤面節點世界座標動態換算，不寫死像素 */
  private boardCenterLocal(): Vec3 {
    const ui = this.node.getComponent(UITransform);
    const boardNode = this.reelView?.node ?? this.node;
    if (!ui) {
      return new Vec3(boardNode.position.x, boardNode.position.y, 0);
    }
    const local = ui.convertToNodeSpaceAR(boardNode.worldPosition);
    return new Vec3(local.x, local.y, 0);
  }

  private placeDialogParts(center: Vec3): void {
    const parts = [this.cardNode, this.starDiscNode, this.trailsRoot, this.stardustRoot, this.goldDotsRoot];
    for (const node of parts) {
      if (node) {
        node.setPosition(center);
      }
    }
    if (this.sweepNode) {
      this.sweepNode.setPosition(center.x, center.y, 0);
      this.sweepNode.angle = 18;
    }
  }

  private applyCopy(opts: FreeGameIntroShowOptions): void {
    if (this.countLabel) {
      this.countLabel.string = String(Math.max(0, Math.floor(opts.remaining)));
    }
    const payoutText = freeGamePayoutPillText(opts.scatterWin);
    if (this.payoutPill) {
      this.payoutPill.active = payoutText !== null;
    }
    if (this.payoutLabel) {
      this.payoutLabel.string = payoutText ?? '';
    }
  }

  private spawnTrails(cells: readonly (readonly [number, number])[]): void {
    const root = this.trailsRoot;
    if (!root || !this.trailFrame) {
      return;
    }
    const specs = buildFreeGameTrails(cells, REEL_PITCH, BOARD_COLUMNS);
    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i];
      if (!spec.visible) {
        continue;
      }
      const node = this.createFxNode(root, `Trail_${i}`, this.trailFrame, FREE_GAME_LAYERS.trail, 0, 0.5);
      node.setPosition(spec.x, spec.y, 0);
      node.angle = spec.angleDeg;
      const ui = node.getComponent(UITransform);
      ui?.setContentSize(spec.length, 14);
      this.trailNodes.push(node);
    }
  }

  private spawnDust(center: Vec3): void {
    const root = this.stardustRoot;
    if (!root || !this.stardustFrame) {
      return;
    }
    for (let i = 0; i < DUST_COUNT; i += 1) {
      const node = this.createFxNode(root, `Dust_${i}`, this.stardustFrame, FREE_GAME_LAYERS.stardust);
      const sprite = node.getComponent(Sprite);
      if (!sprite) {
        continue;
      }
      const fx = (((i * 0.61803398875 + 0.23) % 1) * 2 - 1) * 300;
      const fy = (((i * 0.38196601125 + 0.41) % 1) * 2 - 1) * 210;
      const size = 14 + (i % 4) * 4;
      const ui = node.getComponent(UITransform);
      ui?.setContentSize(size, size);
      node.setPosition(center.x + fx, center.y + fy, 0);
      this.dustSeeds.push({
        node,
        sprite,
        baseX: fx,
        baseY: fy,
        speed: 16 + (i * 13) % 26,
        swayAmp: 10 + (i % 3) * 6,
        swaySpeed: 0.7 + (i % 5) * 0.22,
        phase: i * 0.9,
        size,
      });
    }
  }

  private createFxNode(
    parent: Node,
    name: string,
    frame: SpriteFrame | null,
    order: number,
    ax = 0.5,
    ay = 0.5,
  ): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(ax, ay);
    ui.setContentSize(1, 1);
    const sprite = node.addComponent(Sprite);
    sprite.type = Sprite.Type.SIMPLE;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
    sprite.color = new Color(255, 255, 255, 255);
    const sorting = node.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = order;
    parent.addChild(node);
    return node;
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
  }

  private beginExit(): void {
    if (this.exitStarted) {
      return;
    }
    this.exitStarted = true;
    if (this.hintPill) {
      this.hintPill.active = false;
    }
    if (this.sweepNode) {
      this.sweepNode.active = false;
    }
    this.computeDotTarget();
    this.spawnDots();
  }

  private computeDotTarget(): void {
    const ui = this.node.getComponent(UITransform);
    const labelNode = this.freeGamePanel?.remainingLabel?.node ?? null;
    if (!ui || !labelNode) {
      this.dotTarget = this.boardCenterLocal();
      return;
    }
    const p = ui.convertToNodeSpaceAR(labelNode.worldPosition);
    this.dotTarget = new Vec3(p.x, p.y, 0);
  }

  private spawnDots(): void {
    const root = this.goldDotsRoot;
    if (!root || !this.goldDotFrame || this.dotSeeds.length > 0) {
      return;
    }
    const center = this.boardCenterLocal();
    const offsets: [number, number][] = [
      [0, 0],
      [-36, 22],
      [36, -20],
      [-64, -8],
      [64, 14],
    ];
    for (let i = 0; i < DOT_COUNT; i += 1) {
      const node = this.createFxNode(root, `Dot_${i}`, this.goldDotFrame, FREE_GAME_LAYERS.goldDot);
      const sprite = node.getComponent(Sprite);
      if (!sprite) {
        continue;
      }
      const ui = node.getComponent(UITransform);
      ui?.setContentSize(26, 26);
      const sx = center.x + offsets[i][0];
      const sy = center.y + offsets[i][1];
      node.setPosition(sx, sy, 0);
      this.dotSeeds.push({ node, sprite, startX: sx, startY: sy });
    }
  }

  update(dt: number): void {
    if (this.ctrl.phase === 'off' || !this.ready) {
      return;
    }
    this.fxTime += dt;
    const ev = this.ctrl.tick(dt * 1000);
    this.handleEvent(ev);
    if (!this.ctrl.isDialogActive() && !this.ctrl.isRetriggerActive()) {
      return;
    }
    this.renderPhase();
  }

  private handleEvent(ev: FreeGameIntroEvent): void {
    if (ev === 'idle') {
      this.applyIdleVisual();
    } else if (ev === 'exit') {
      this.beginExit();
    } else if (ev === 'done') {
      this.finishShow();
    } else if (ev === 'retrigger-done') {
      this.finishRetrigger();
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
  }

  private renderPhase(): void {
    const phase = this.ctrl.phase;
    if (phase === 'retrigger') {
      this.renderRetrigger();
      return;
    }
    this.renderDialog(phase);
  }

  private renderRetrigger(): void {
    const p = this.ctrl.progress;
    const fadeIn = Math.min(1, p / 0.25);
    const fadeOut = Math.min(1, (1 - p) / 0.3);
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
    if (this.retriggerOpacity) {
      this.retriggerOpacity.opacity = Math.round(255 * alpha);
    }
  }

  private renderDialog(phase: string): void {
    const t = this.ctrl.currentTimings;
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
      this.renderAmbient(eased);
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
      this.renderAmbient(1);
      return;
    }
    if (phase === 'exit') {
      const e = this.ctrl.elapsedMs;
      const fade = Math.min(1, e / Math.max(1, t.exitFadeMs));
      const alpha = 1 - fade;
      if (this.dimNode) {
        this.setSpriteAlpha(this.dimNode, alpha);
      }
      this.setCardAlpha(alpha);
      if (this.starDiscNode) {
        this.setSpriteAlpha(this.starDiscNode, alpha);
      }
      this.renderAmbient(alpha);
      this.renderDots(e);
    }
  }

  private renderSweep(p: number): void {
    const node = this.sweepNode;
    if (!node || !node.active) {
      return;
    }
    const center = this.boardCenterLocal();
    const halfW = 300;
    node.setPosition(center.x + (-halfW - 60 + (halfW * 2 + 120) * p), center.y, 0);
    const alpha = Math.sin(Math.PI * p);
    this.setSpriteAlpha(node, alpha * 0.85);
  }

  private renderAmbient(alpha: number): void {
    if (this.starDiscNode) {
      this.starDiscNode.angle = (this.fxTime * DISC_ROTATE_SPEED) % 360;
    }
    this.renderDust(alpha);
    for (const node of this.trailNodes) {
      this.setSpriteAlpha(node, alpha * TRAIL_ALPHA);
    }
  }

  private renderDust(alpha: number): void {
    const center = this.boardCenterLocal();
    const halfH = 220;
    for (const dust of this.dustSeeds) {
      const travel = (dust.baseY + 220 + this.fxTime * dust.speed) % (halfH * 2);
      const y = -halfH + travel;
      const x = dust.baseX + Math.sin(this.fxTime * dust.swaySpeed + dust.phase) * dust.swayAmp;
      dust.node.setPosition(center.x + x, center.y + y, 0);
      const twinkle = 0.55 + 0.45 * Math.sin(this.fxTime * 2.1 + dust.phase * 1.7);
      this.setSpriteAlpha(dust.node, alpha * twinkle, dust.sprite);
    }
  }

  private renderDots(elapsedMs: number): void {
    if (this.dotSeeds.length === 0) {
      return;
    }
    const flyMs = Math.max(1, this.timings.dotFlyMs);
    const count = this.dotSeeds.length;
    const stagger = (flyMs * DOT_STAGGER_RATIO) / Math.max(1, count - 1);
    const flyDur = Math.max(1, flyMs - stagger * (count - 1));
    for (let i = 0; i < count; i += 1) {
      const dot = this.dotSeeds[i];
      const raw = (elapsedMs - i * stagger) / flyDur;
      const p = Math.max(0, Math.min(1, raw));
      const eased = p * p * (3 - 2 * p);
      const x = dot.startX + (this.dotTarget.x - dot.startX) * eased;
      const y = dot.startY + (this.dotTarget.y - dot.startY) * eased;
      dot.node.setPosition(x, y, 0);
      const scale = 1 - 0.3 * eased;
      dot.node.setScale(scale, scale, 1);
      const alpha = raw <= 0 ? 0 : raw < 0.85 ? 1 : Math.max(0, 1 - (raw - 0.85) / 0.15);
      this.setSpriteAlpha(dot.node, alpha, dot.sprite);
    }
    if (!this.dotArrived && elapsedMs >= flyMs) {
      this.dotArrived = true;
      const cb = this.goldDotCallback;
      this.goldDotCallback = null;
      cb?.();
      this.freeGamePanel?.pulseRemaining();
    }
  }

  private setCardAlpha(alpha: number): void {
    if (this.cardOpacity) {
      this.cardOpacity.opacity = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    }
  }

  private setSpriteAlpha(node: Node, alpha: number, sprite?: Sprite | null): void {
    const comp = sprite ?? node.getComponent(Sprite);
    if (!comp) {
      return;
    }
    const a = Math.round(255 * Math.max(0, Math.min(1, alpha)));
    comp.color = new Color(255, 255, 255, a);
  }

  private finishShow(): void {
    this.clearPools();
    this.hideDialogParts();
    if (this.hintPill) {
      this.hintPill.active = false;
    }
    this.reelView?.clearHighlights();
    this.node.active = false;
    const pendingGoldDot = this.goldDotCallback;
    this.goldDotCallback = null;
    pendingGoldDot?.();
    const resolve = this.resolveShow;
    this.resolveShow = null;
    resolve?.();
  }

  private finishRetrigger(): void {
    if (this.retriggerBanner) {
      this.retriggerBanner.active = false;
    }
    this.node.active = false;
    const resolve = this.resolveRetrigger;
    this.resolveRetrigger = null;
    resolve?.();
  }

  private clearPools(): void {
    const destroyAll = (root: Node | null): void => {
      if (!root) {
        return;
      }
      const children = [...root.children];
      for (const child of children) {
        child.destroy();
      }
      root.removeAllChildren();
    };
    destroyAll(this.trailsRoot);
    destroyAll(this.stardustRoot);
    destroyAll(this.goldDotsRoot);
    this.trailNodes = [];
    this.dustSeeds = [];
    this.dotSeeds = [];
  }
}
