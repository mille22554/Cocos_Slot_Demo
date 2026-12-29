// 5×3 老虎機入口元件：串假後端、轉輪演出、贏分輪播、免費遊戲流程
import {
  _decorator,
  Component,
  EventKeyboard,
  input,
  Input,
  KeyCode,
  Label,
  Layers,
  Node,
  ResolutionPolicy,
  Sorting2D,
  Sprite,
  tween,
  UITransform,
  Vec3,
  view,
} from 'cc';
import type { Tween } from 'cc';
import {
  BET_LEVELS,
  BIG_WIN_THRESHOLD,
  BOARD_COLUMNS,
  BOARD_ROWS,
  DEFAULT_BET,
  INITIAL_BALANCE,
  isDebugFeatureAllowed,
  LINE_BET_DIVISOR,
  MEGA_WIN_THRESHOLD,
  shouldShowDebugPanel,
  SYMBOL_LABELS,
} from '../common/slot53Config';
import type { SymbolId } from '../common/slot53Config';
import { AnticipationController, findAnticipationTriggerCol } from '../common/anticipation';
import type { AnticipationViewState } from '../common/anticipation';
import {
  fgActionGuardUntil,
  hideRoundWinForIntro,
  restoreRoundWinFromIntro,
} from '../common/freeGameIntro';
import type { RoundWinHideState } from '../common/freeGameIntro';
import { SPEED_PROFILES } from '../common/speedTiers';
import type { SpeedProfile, SpeedTier } from '../common/speedTiers';
import { formatAmount } from '../common/uiKit';
import { countUpIntegerValue, formatIntegerAmount } from '../common/format';
import { Slot53DisplayModel } from '../common/slot53Display';
import { StateMachine } from '../common/stateMachine';
import { Slot53Server } from '../server/slot53Server';
import { defaultSeed } from '../server/rng';
import type { Cell, DebugScenario, SpinResult } from '../server/types';
import { ControlBar } from './ControlBar';
import { DebugPanel } from './DebugPanel';
import { FreeGameEnd } from './FreeGameEnd';
import { FreeGameIntro } from './FreeGameIntro';
import { FreeGamePanel } from './FreeGamePanel';
import { HelpOverlay } from './HelpOverlay';
import { ReelView } from './ReelView';
import { Slot53AudioService } from './Slot53Audio';
import { SymbolLibrary } from './SymbolLibrary';
import { TopBar } from './TopBar';

const { ccclass, property } = _decorator;

export const DESIGN_WIDTH = 1280;
export const DESIGN_HEIGHT = 720;

type AppState = 'IDLE' | 'REQUESTING' | 'SPINNING' | 'PRESENTING_WIN' | 'BANNER' | 'FREE_GAME_WAIT';

interface TimedTask {
  elapsed: number;
  duration: number;
  onProgress: (p: number) => void;
  resolve: () => void;
  skippable: boolean;
}

const STATE_TRANSITIONS: Partial<Record<AppState, readonly AppState[]>> = {
  IDLE: ['REQUESTING'],
  REQUESTING: ['SPINNING', 'IDLE'],
  SPINNING: ['PRESENTING_WIN'],
  PRESENTING_WIN: ['BANNER', 'FREE_GAME_WAIT', 'IDLE'],
  BANNER: ['FREE_GAME_WAIT', 'IDLE'],
  FREE_GAME_WAIT: ['REQUESTING'],
};

const DEBUG_SCENARIOS: readonly DebugScenario[] = ['trigger-free', 'big-win', 'wild-collect', 'retrigger'];
// 急停／跳過後的短暫輸入防護：避免連點第二下在回到 IDLE 後誤觸下一轉或重複觸發
const ACTION_GUARD_MS = 300;

@ccclass('Slot53App')
export class Slot53App extends Component {
  @property(TopBar) topBar: TopBar | null = null;
  @property(ControlBar) controlBar: ControlBar | null = null;
  @property(ReelView) reelView: ReelView | null = null;
  @property(FreeGamePanel) freeGamePanel: FreeGamePanel | null = null;
  @property(HelpOverlay) helpOverlay: HelpOverlay | null = null;
  @property(SymbolLibrary) symbolLibrary: SymbolLibrary | null = null;
  // 右側「下注資訊」卡上的兩個數值標籤（Main scene 指派）
  @property(Label) betInfoBetLabel: Label | null = null;
  @property(Label) betInfoLineBetLabel: Label | null = null;
  // 演出用 UI（Main scene 指派）
  @property(Label) lineWinLabel: Label | null = null;
  @property(Node) toastNode: Node | null = null;
  @property(Label) toastLabel: Label | null = null;
  @property(FreeGameIntro) freeGameIntro: FreeGameIntro | null = null;
  @property(FreeGameEnd) freeGameEnd: FreeGameEnd | null = null;
  @property(Node) bannerOverlay: Node | null = null;
  @property(Label) bannerTitle: Label | null = null;
  @property(Label) bannerAmount: Label | null = null;
  @property(Label) bannerHint: Label | null = null;
  @property(Node) skipCatcher: Node | null = null;

  private server!: Slot53Server;
  private stateMachine!: StateMachine<AppState>;
  private betIndex = 0;
  private currentBet = DEFAULT_BET;
  private displayBet = DEFAULT_BET;
  private lockedBet = 0;
  private knownBalance = INITIAL_BALANCE;
  /** 玩家目前選的加速檔位；下一轉開始時才鎖定生效 */
  private liveSpeedTier: SpeedTier = 0;
  /** 這一轉鎖定的加速檔位（免費遊戲每局各自鎖定） */
  private spinSpeedTier: SpeedTier = 0;
  private freeGameActive = false;
  private lastMultiplierShown = 1;
  private lastGrid: Cell[][] = [];
  private debugScenarios: DebugScenario[] = [];
  private debugSeed = 0;
  private debugPanel: DebugPanel | null = null;
  private debugAccess: { hostname: string; isPreview: boolean; debugParam: string | undefined } = {
    hostname: '',
    isPreview: false,
    debugParam: undefined,
  };

  private spinStartTime = 0;
  private pendingResult: SpinResult | null = null;
  private pendingBet = 0;
  private anticipation: AnticipationController | null = null;
  private quickStopRequested = false;
  private quickStopPromise: Promise<void> | null = null;
  private skipRequested = false;
  /** 連點防護截止時間（Date.now 毫秒） */
  private actionGuardUntil = 0;
  private activeTimed: TimedTask | null = null;
  private toastHideAt = 0;
  private bannerMask: Node | null = null;
  /** 自動模式開關（由 ControlBar 自動鈕與 Slot53App 狀態機共同守門） */
  private autoActive = false;
  /** 自動模式下一局間隔倒數（由 update 推進；可不依賴 activeTimed 獨立取消） */
  private autoWaitPending = false;
  private autoWaitRemainingMs = 0;
  /** 自動轉動中按說明頁：先停自動，等本局結束回到 IDLE 再開說明頁 */
  private pendingHelpOpen = false;
  /** 報獎期間隱藏盤面下方「本局贏分」前記下的可見狀態（退場原樣恢復） */
  private roundWinHideState: RoundWinHideState | null = null;
  /** UI 顯示時序模型：狀態層即時寫入，畫面欄位依事件／計時更新（防回應劇透） */
  private displayModel = new Slot53DisplayModel(0);
  private lastPanelKey = 'hidden';
  private lastPanelMultiplier: number | null = null;
  private activeCoins: { node: Node; tween: Tween<Node> }[] = [];
  /** 程序化音效服務（無外部音檔；首次互動才建 AudioContext） */
  private audio = new Slot53AudioService();

  onLoad(): void {
    view.setDesignResolutionSize(DESIGN_WIDTH, DESIGN_HEIGHT, ResolutionPolicy.SHOW_ALL);

    const params = this.readQueryParams();
    const seedParam = params.seed !== undefined ? Number(params.seed) : NaN;
    const initialSeed = Number.isFinite(seedParam) ? seedParam : defaultSeed();
    this.debugSeed = initialSeed;
    const initialBalance = params.balance !== undefined ? Number(params.balance) : undefined;
    const env = globalThis as { location?: { hostname?: string }; CC_EDITOR?: boolean };
    const host = env.location?.hostname ?? '';
    const isPreview = env.CC_EDITOR === true;
    const debugAllowed = isDebugFeatureAllowed(host, isPreview);
    // ?scenario= only allowed on strict local host or editor preview; non-local ignored, never queued
    const scenarioRaw =
      debugAllowed && params.scenario ? params.scenario.split(',').map((s) => s.trim()).filter(Boolean) : [];
    this.debugScenarios = scenarioRaw.filter((s): s is DebugScenario => (DEBUG_SCENARIOS as readonly string[]).includes(s));
    const showDebugPanel = shouldShowDebugPanel(host, isPreview, params.debug);
    this.debugAccess = { hostname: host, isPreview, debugParam: params.debug };
    const debugModeEnabled = showDebugPanel || this.debugScenarios.length > 0;

    this.server = new Slot53Server({
      seed: initialSeed,
      initialBalance: typeof initialBalance === 'number' && Number.isFinite(initialBalance) ? initialBalance : undefined,
      debugMode: debugModeEnabled,
    });
    const snapshot = this.server.getSnapshot();
    this.knownBalance = snapshot.balance;
    this.displayModel = new Slot53DisplayModel(snapshot.balance);

    const defaultIndex = BET_LEVELS.indexOf(DEFAULT_BET);
    this.betIndex = defaultIndex >= 0 ? defaultIndex : 0;
    this.currentBet = BET_LEVELS[this.betIndex];
    this.displayBet = this.currentBet;

    this.stateMachine = new StateMachine<AppState>({
      initial: 'IDLE',
      transitions: STATE_TRANSITIONS,
    });
    this.stateMachine.onChange((next) => this.applyStateUi(next));

    this.setKnownBalance(this.knownBalance);
    this.topBar?.setWin(0);

    this.controlBar?.setHandlers({
      onBetMinus: () => this.changeBet(-1),
      onBetPlus: () => this.changeBet(1),
      onHelp: () => this.openHelp(),
      onStart: () => this.handleStartPress(),
      onAuto: () => this.handleAutoPress(),
      onButtonClick: () => {
        this.audio.buttonClick();
      },
      onSoundChange: (on) => {
        this.audio.setEnabled(on);
      },
      onSpeedChange: (tier) => {
        this.liveSpeedTier = tier;
        // 自動模式回合間隔也依新檔位調整（下一局開始時才鎖定轉動檔位）
        if (this.autoWaitPending) {
          this.autoWaitRemainingMs = SPEED_PROFILES[tier].autoNextSpinGapMs;
        }
      },
    });
    // 音效開關沿用既有按鈕與 localStorage（存關時不建立 AudioContext）
    this.audio.setInitialEnabled(this.controlBar?.isSoundOn() ?? true);
    this.audio.attachLifecycle();
    this.liveSpeedTier = this.controlBar?.getSpeedTier() ?? 0;
    this.controlBar?.setAutoActive(false);

    this.helpOverlay?.setup(() => {
      this.audio.buttonClick();
      this.controlBar?.setInteractionLocked(false);
    });

    this.freeGamePanel?.setInfo(null);

    if (this.reelView) {
      if (!this.reelView.symbolLibrary) {
        this.reelView.symbolLibrary = this.symbolLibrary;
      }
      this.reelView.ensureBuilt();
      this.reelView.setColumnStopCallback((_col, cells) => {
        this.audio.reelStop(cells.some((cell) => cell.symbol === 'SCATTER'));
      });
      this.lastGrid = buildDemoGrid();
      this.reelView.setGrid(this.lastGrid, this.currentBet);
    }

    this.skipCatcher?.on(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    this.bannerOverlay?.on(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    this.bannerMask = this.bannerOverlay?.getChildByName('Mask') ?? null;
    this.bannerMask?.on(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);

    this.applyStateUi('IDLE');
    this.syncBet();
    if (showDebugPanel) {
      this.createDebugPanel();
    }
  }

  onDestroy(): void {
    input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    this.skipCatcher?.off(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    this.bannerOverlay?.off(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    this.bannerMask?.off(Node.EventType.TOUCH_END, this.onSkipTouch, this);
    this.audio.dispose();
    this.debugPanel?.destroy();
    this.debugPanel = null;
  }

  update(dt: number): void {
    if (this.displayModel.tick(dt * 1000)) {
      this.syncPanelUi();
    }
    if (this.activeTimed) {
      const task = this.activeTimed;
      task.elapsed += dt * 1000;
      const p = Math.min(1, task.elapsed / task.duration);
      task.onProgress(p);
      if (p >= 1) {
        this.activeTimed = null;
        task.resolve();
      }
    }
    if (this.toastNode && this.toastNode.active && Date.now() >= this.toastHideAt) {
      this.toastNode.active = false;
    }
    if (this.autoWaitPending) {
      this.autoWaitRemainingMs -= dt * 1000;
      if (this.autoWaitRemainingMs <= 0) {
        this.cancelAutoWait();
        if (this.autoActive && !this.pendingHelpOpen && this.stateMachine.getState() === 'IDLE') {
          void this.startBaseSpin();
        }
      }
    }
  }

  /** 供後續步驟更新右側免費遊戲資訊；傳 null 隱藏 */
  setFreeGameInfo(info: Parameters<FreeGamePanel['setInfo']>[0]): void {
    this.freeGamePanel?.setInfo(info);
  }

  getCurrentBet(): number {
    return this.currentBet;
  }

  private onSkipTouch(): void {
    this.audio.onUserGesture();
    this.requestSkip();
  }

  private onKeyDown(event: EventKeyboard): void {
    this.audio.onUserGesture();
    if (event.keyCode !== KeyCode.SPACE) {
      return;
    }
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    this.handleStartPress();
  }

  private handleStartPress(): void {
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    if (this.freeGameIntro?.isDialogActive()) {
      this.freeGameIntro.press();
      return;
    }
    if (this.freeGameEnd?.isDialogActive()) {
      this.freeGameEnd.press();
      return;
    }
    if (this.freeGameIntro?.isRetriggerActive()) {
      return;
    }
    if (this.isActionGuarded()) {
      return;
    }
    if (this.stateMachine.getState() === 'IDLE') {
      void this.startBaseSpin();
    } else {
      this.requestSkip();
    }
  }

  private isActionGuarded(): boolean {
    return Date.now() < this.actionGuardUntil;
  }

  private requestSkip(): void {
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    if (this.freeGameIntro?.isDialogActive()) {
      this.freeGameIntro.press();
      return;
    }
    if (this.freeGameEnd?.isDialogActive()) {
      this.freeGameEnd.press();
      return;
    }
    if (this.freeGameIntro?.isRetriggerActive() || this.isActionGuarded()) {
      return;
    }
    const state = this.stateMachine.getState();
    if (state === 'IDLE') {
      this.handleStartPress();
      return;
    }
    if (state === 'REQUESTING' || state === 'SPINNING') {
      this.quickStopRequested = true;
      this.actionGuardUntil = Date.now() + ACTION_GUARD_MS;
      if (state === 'REQUESTING') {
        // 還在等假後端延遲：直接加速回應，讓急停不用等完 150–400ms
        this.server.hurryDelay();
      }
      this.finishActiveTimed();
      if (state === 'SPINNING' && this.pendingResult) {
        // 結果已到：立即落位到最終盤面
        void this.startQuickStop(this.pendingResult.grid, this.pendingBet);
      }
      return;
    }
    this.skipRequested = true;
    this.actionGuardUntil = Date.now() + ACTION_GUARD_MS;
    // 跳過／中斷停全部目前與排程音（急停 SPINNING/REQUESTING 不走此分支，只停期待音）
    this.audio.stopAll();
    if (state === 'PRESENTING_WIN') {
      // 跳過演出：一次同步最終值並取消所有延遲 callback（急停 SPINNING/REQUESTING 不走此分支）
      this.flushDisplayForSkip();
    }
    this.finishActiveTimed();
  }

  private async startBaseSpin(): Promise<void> {
    this.cancelAutoWait();
    if (this.stateMachine.getState() !== 'IDLE') {
      return;
    }
    if (this.knownBalance < this.currentBet) {
      this.showToast('餘額不足');
      if (this.autoActive) {
        this.stopAutoMode();
      }
      return;
    }
    await this.playBaseSpin();
    if (this.pendingHelpOpen) {
      // 自動轉動中按說明頁：本局（含免費遊戲）完整結束後才開說明頁
      this.pendingHelpOpen = false;
      this.openHelp();
      return;
    }
    this.scheduleAutoNext();
  }

  private async playBaseSpin(): Promise<void> {
    const result = await this.playSpin(false);
    if (!result) {
      if (this.autoActive) {
        this.stopAutoMode();
      }
      return;
    }
    if (result.freeGame.triggered) {
      this.skipRequested = false;
      this.transition('BANNER');
      await this.showFreeGameIntro(result);
      this.transition('FREE_GAME_WAIT');
      await this.playFreeGameLoop();
      this.transition('IDLE');
    } else {
      this.transition('IDLE');
    }
  }

  /** 免費遊戲報獎宣告卡：入場／待機／退場與金點飛行；退場完成才交接下一轉 */
  private async showFreeGameIntro(result: SpinResult): Promise<void> {
    const scatterWin = Object.prototype.hasOwnProperty.call(result, 'scatterWin') ? result.scatterWin : undefined;
    const scatterCells = this.findCells(result.grid, 'SCATTER').slice(0, 5);
    // 初次觸發：報獎待機面板先顯示 0，剩餘次數等退場金點抵達才揭曉
    this.displayModel.onTriggerPanelShown();
    this.syncPanelUi();
    this.setRoundWinHiddenForIntro(true);
    this.controlBar?.setSkipElevated(true);
    try {
      if (this.freeGameIntro) {
        await this.freeGameIntro.show({
          remaining: result.freeGame.remaining,
          scatterWin,
          scatterCells,
          tier: this.spinSpeedTier,
          autoClose: this.autoActive,
          onGoldDotArrived: () => this.handleGoldDotArrived(),
          onCardShown: () => this.audio.freeGameIntro(),
        });
      } else {
        this.handleGoldDotArrived();
      }
    } finally {
      this.controlBar?.setSkipElevated(false);
      this.setRoundWinHiddenForIntro(false);
      this.actionGuardUntil = fgActionGuardUntil(Date.now());
    }
  }

  /** 報獎退場金點抵達：揭曉初次觸發的剩餘次數（報獎待機跳過仍保留此抵達音） */
  private handleGoldDotArrived(): void {
    this.audio.goldDotArrive();
    if (this.displayModel.onGoldDotArrived()) {
      this.syncPanelUi();
    }
  }

  /** 結算卡退出完成：只清右側免費面板（頂列贏分／本局贏分保留到下次起轉歸零） */
  private handleSettlementExit(): void {
    if (this.displayModel.onSettlementExit()) {
      this.syncPanelUi();
    }
  }

  /** 期待音效旁路：聚焦升調、空檔熄音、最後一欄強階再升、正常結束收尾 */
  private handleAnticipationAudio(state: AnticipationViewState): void {
    if (state.active && state.focusCol >= 0) {
      this.audio.startAnticipation(state.strong, state.focusCol);
    } else if (state.phase === 'complete' || state.phase === 'miss') {
      this.audio.finishAnticipation();
    } else {
      this.audio.stopAnticipation();
    }
  }

  /**
   * 免費遊戲結束結算卡：沿用報獎卡視覺／既有排序，取代舊「免費遊戲結束」裸文字橫幅；
   * 報獎期間同樣只隱藏盤面下方「本局贏分」（不動計算），退出後原樣恢復；不顯示星軌／金點。
   */
  private async showFreeGameEnd(result: SpinResult): Promise<void> {
    const rawFree = result.freeGame as unknown as Record<string, unknown>;
    const totalSpins = rawFree.totalSpins;
    const maxMultiplier = rawFree.maxMultiplier;
    this.setRoundWinHiddenForIntro(true);
    this.controlBar?.setSkipElevated(true);
    try {
      if (this.freeGameEnd) {
        await this.freeGameEnd.show({
          totalWin: result.freeGame.totalWin,
          totalSpins,
          maxMultiplier,
          tier: this.spinSpeedTier,
          autoClose: this.autoActive,
          onExit: () => this.handleSettlementExit(),
          onCountUpTick: () => this.audio.settlementCountTick(result.freeGame.totalWin),
        });
      }
    } finally {
      this.controlBar?.setSkipElevated(false);
      this.setRoundWinHiddenForIntro(false);
      this.actionGuardUntil = fgActionGuardUntil(Date.now());
    }
  }

  /** 再觸發輕量橫幅（期間忽略點擊／空白／跳過；不隱藏本局贏分、無星軌與金點） */
  private async showFreeGameRetrigger(remaining: number): Promise<void> {
    if (this.freeGameIntro) {
      await this.freeGameIntro.showRetrigger(remaining, this.spinSpeedTier);
    }
    this.actionGuardUntil = fgActionGuardUntil(Date.now());
  }

  /** 報獎期間只隱藏盤面下方「本局贏分」，不改字串與計算；退場恢復原可見狀態 */
  private setRoundWinHiddenForIntro(hidden: boolean): void {
    if (!this.lineWinLabel) {
      return;
    }
    if (hidden) {
      this.roundWinHideState = hideRoundWinForIntro(this.lineWinLabel.node.active);
      this.lineWinLabel.node.active = false;
      return;
    }
    if (this.roundWinHideState) {
      const restore = restoreRoundWinFromIntro(this.roundWinHideState);
      this.lineWinLabel.node.active = restore === true;
      this.roundWinHideState = null;
    }
  }

  private async playFreeGameLoop(): Promise<void> {
    this.freeGameActive = true;
    const snap = this.server.getSnapshot();
    this.lockedBet = snap.freeGame.bet > 0 ? snap.freeGame.bet : this.currentBet;
    this.displayBet = this.lockedBet;
    this.syncBet();
    this.syncPanelUi();
    this.lastMultiplierShown = snap.freeGame.multiplier;

    while (this.freeGameActive) {
      await this.runTimed(this.speedProfile.freeGameGapMs, () => {}, true);
      const result = await this.playSpin(true);
      if (!result) {
        this.freeGameActive = false;
        break;
      }
      const after = this.server.getSnapshot();
      if (result.freeGame.retriggered) {
        // +N 橫幅出現（同步啟動）時才把 +N 加進面板顯示剩餘次數；跳過已 flush 時不重複加
        const retriggerAdded = this.displayModel.retriggerAdded;
        if (this.displayModel.onRetriggerBannerShown()) {
          this.syncPanelUi();
        }
        this.audio.retriggerBanner();
        await this.showFreeGameRetrigger(retriggerAdded > 0 ? retriggerAdded : result.freeGame.remaining);
      }
      if (after.freeGame.active && after.freeGame.multiplier > this.lastMultiplierShown) {
        this.lastMultiplierShown = after.freeGame.multiplier;
        this.showToast(`倍率升級 ×${after.freeGame.multiplier}`);
      }
      if (result.freeGame.justEnded) {
        this.skipRequested = false;
        this.transition('BANNER');
        await this.showFreeGameEnd(result);
        this.freeGameActive = false;
        break;
      }
      if (!result.freeGame.active) {
        this.freeGameActive = false;
        break;
      }
      this.transition('FREE_GAME_WAIT');
    }

    this.freeGameActive = false;
    this.lockedBet = 0;
    this.displayBet = this.currentBet;
    this.syncBet();
    // 結算退出已由結算卡 onExit 只清右側免費面板；頂列贏分／本局贏分保留到下次起轉歸零
  }

  private async playSpin(isFreeSpin: boolean): Promise<SpinResult | null> {
    const betForRequest = isFreeSpin ? this.lockedBet : this.currentBet;
    this.cancelActiveCoins();
    if (!isFreeSpin) {
      // 起轉扣注顯示（前端不改後端餘額；最終以回應 balanceAfter 為準）
      this.displayModel.beginBaseSpin(this.currentBet);
      this.setKnownBalance(this.displayModel.shown.balance);
    } else {
      // 起轉剩餘次數 -1（不扣餘額）
      this.displayModel.beginFreeSpin();
      this.syncPanelUi();
    }
    this.setShownWin(0);
    this.hideLineWin();
    this.audio.stopAnticipation();
    this.reelView?.clearHighlights();
    this.reelView?.clearAnticipationImmediate();
    this.anticipation = null;
    this.quickStopRequested = false;
    this.quickStopPromise = null;
    this.skipRequested = false;
    this.pendingResult = null;
    this.pendingBet = betForRequest;
    // 每轉開始鎖定當下檔位：轉動中切換加速只影響下一轉（免費遊戲下一局）
    this.spinSpeedTier = this.liveSpeedTier;
    this.reelView?.startSpin(betForRequest, this.spinSpeedTier);
    this.audio.spinStart();
    this.spinStartTime = Date.now();
    this.transition('REQUESTING');

    let result: SpinResult;
    try {
      const scenario = this.takeDebugScenario();
      result = await this.server.spin({ bet: betForRequest, debugScenario: scenario });
    } catch (err) {
      this.audio.stopAll();
      if (!isFreeSpin) {
        this.setKnownBalance(this.knownBalance + this.currentBet);
      }
      this.reelView?.setGrid(this.lastGrid, this.displayBet);
      this.anticipation = null;
      this.showToast(err instanceof Error ? err.message : '轉動失敗');
      if (this.autoActive) {
        this.stopAutoMode();
      }
      if (isFreeSpin) {
        this.freeGameActive = false;
        this.lockedBet = 0;
        this.displayBet = this.currentBet;
        this.syncBet();
        this.displayModel.hidePanelForError();
        this.syncPanelUi();
      }
      this.transition('IDLE');
      return null;
    }

    this.pendingResult = result;
    this.pendingBet = betForRequest;
    // 回應到達：只即時寫入狀態層，不更新任何會劇透的 UI 顯示欄位，也不播音效
    this.audio.onSpinResponse();
    const postSnapshot = this.server.getSnapshot();
    this.displayModel.onResponse({
      isFreeSpin,
      balanceAfter: result.balanceAfter,
      totalWin: result.totalWin,
      multiplier: result.multiplier,
      freeGame: {
        active: result.freeGame.active,
        remaining: result.freeGame.remaining,
        totalWin: result.freeGame.totalWin,
        progress: result.freeGame.progress,
        triggered: result.freeGame.triggered,
        retriggered: result.freeGame.retriggered,
        justEnded: result.freeGame.justEnded,
      },
      snapshotMultiplier: postSnapshot.freeGame.multiplier,
    });
    if (result.freeGame.triggered || isFreeSpin) {
      if (postSnapshot.freeGame.active && postSnapshot.freeGame.bet > 0) {
        this.lockedBet = postSnapshot.freeGame.bet;
        this.displayBet = this.lockedBet;
        this.syncBet();
      }
    }

    this.transition('SPINNING');
    const elapsed = Date.now() - this.spinStartTime;
    const minSpin = this.speedProfile.minSpinMs;
    if (!this.quickStopRequested && elapsed < minSpin) {
      await this.runTimed(minSpin - elapsed, () => {}, true);
    }
    if (this.quickStopRequested) {
      await this.startQuickStop(result.grid, betForRequest);
    } else {
      await this.stopColumnsSequentially(result.grid, betForRequest);
      if (this.quickStopRequested) {
        await this.startQuickStop(result.grid, betForRequest);
      }
    }
    this.anticipation = null;
    // 停輪動畫結束時可見 3 格已是後端 grid；不可再 setGrid 替換可見符號
    this.lastGrid = result.grid;

    // 急停只縮短轉動；進入報獎前必須清掉，否則後續 runTimed 會被立刻跳過
    this.quickStopRequested = false;
    this.quickStopPromise = null;
    this.transition('PRESENTING_WIN');
    this.skipRequested = false;
    // 停輪完成當下：免費觸發（停輪集滿）音效與報獎卡彈出音效分屬不同事件，錯開播
    this.audio.reelsStopped(result.freeGame.triggered || result.freeGame.retriggered);
    await this.presentSpinResult(result, betForRequest);

    // 本局派彩演出結束後才更新面板倍率／落定累積贏分；餘額入帳沿用既有口徑
    this.displayModel.applyPayoutEnd();
    this.syncPanelUi();
    this.setKnownBalance(result.balanceAfter);
    return result;
  }

  private async stopColumnsSequentially(grid: Cell[][], bet: number): Promise<void> {
    const controller = new AnticipationController(BOARD_COLUMNS, 'SCATTER');
    this.anticipation = controller;
    // 本轉鎖定的檔位用於非期待欄位的正常停輪節奏
    const profile = this.speedProfile;
    const stopDuration = profile.stopAnimMs;
    // 權威盤面前綴第一次嚴格累計到 2 顆的欄；該欄停妥前不先啟動後續欄位，
    // 以保留單欄聚焦的期待演出（沒有期待時維持原本逐欄錯開／快、急速同時停輪）
    const triggerCol = findAnticipationTriggerCol(grid, 'SCATTER');
    const initialEnd = triggerCol >= 0 ? triggerCol : BOARD_COLUMNS - 1;
    const initialPromises: Promise<void>[] = [];
    for (let col = 0; col <= initialEnd; col += 1) {
      if (this.quickStopRequested) {
        break;
      }
      if (col > 0) {
        await this.runTimed(profile.stopStaggerMs, () => {}, true);
        if (this.quickStopRequested) {
          break;
        }
      }
      const cells = grid[col] ?? [];
      const stopPromise = this.reelView?.stopColumn(col, cells, bet, stopDuration) ?? Promise.resolve();
      initialPromises.push(
        stopPromise.then(() => {
          if (this.quickStopRequested) {
            return;
          }
          const gapMs = SPEED_PROFILES[this.liveSpeedTier].anticipationGapMs;
          const transition = controller.onColumnSettled(col, cells, gapMs);
          if (transition.type === 'focus') {
            const focusState = controller.getViewState();
            this.reelView?.syncAnticipation(focusState);
            this.handleAnticipationAudio(focusState);
          }
        }),
      );
    }
    // 已開始的欄位由 startQuickStop 加速收尾；未開始的欄位由 quickStop 接手
    await Promise.all(initialPromises);
    if (this.quickStopRequested) {
      return;
    }
    await this.runAnticipationChain(controller, grid, bet);
  }

  /** 單欄聚焦期待鏈：接棒、空檔、集滿 3 顆與最終落空收尾（急停期間會被中斷） */
  private async runAnticipationChain(controller: AnticipationController, grid: Cell[][], bet: number): Promise<void> {
    while (!this.quickStopRequested && controller.getPhase() === 'focus') {
      const state = controller.getViewState();
      const col = state.focusCol;
      // 期待期間切換加速：當前期待欄開始後不重算，下一欄／空檔重新讀取 live 檔位
      const tier = this.liveSpeedTier;
      const anticProfile = SPEED_PROFILES[tier];
      this.reelView?.syncAnticipation(state);
      this.handleAnticipationAudio(state);
      const cells = grid[col] ?? [];
      const stopPromise =
        this.reelView?.stopColumn(col, cells, bet, anticProfile.anticipationMs, true, tier === 2) ??
        Promise.resolve();
      await stopPromise;
      if (this.quickStopRequested) {
        return;
      }
      const gapMs = SPEED_PROFILES[this.liveSpeedTier].anticipationGapMs;
      const transition = controller.onColumnSettled(col, cells, gapMs);
      if (transition.type === 'complete') {
        await this.finishAnticipationComplete(controller, grid, bet, col, cells);
        return;
      }
      if (transition.type !== 'gap') {
        return;
      }
      // 落空立即熄框（淡出 ≤ 當檔空檔，急速直接熄滅）；壓暗與已停 SCATTER 脈動維持
      const fadeMs = this.liveSpeedTier === 2 ? 0 : gapMs;
      const gapState = controller.getViewState();
      this.reelView?.syncAnticipation(gapState, { frameFadeMs: fadeMs });
      this.handleAnticipationAudio(gapState);
      await this.runTimed(gapMs, () => {}, true);
      if (this.quickStopRequested) {
        return;
      }
      // 接棒二次檢查該欄仍未停且轉動中；空檔期間若已集滿 3 顆會先轉為 complete
      const baton = controller.onGapElapsed((c) => this.reelView?.isColumnSpinning(c) ?? false);
      if (baton.type === 'focus') {
        continue;
      }
      if (baton.type === 'complete') {
        await this.finishAnticipationComplete(controller, grid, bet, col, cells);
        return;
      }
      if (baton.type === 'final-miss') {
        // 最終欄落空：框淡出、亮度回穩、脈動平滑回 1.0
        const missState = controller.getViewState();
        this.reelView?.syncAnticipation(missState, { frameFadeMs: 0 });
        this.handleAnticipationAudio(missState);
        return;
      }
      return;
    }
  }

  /** 集滿第 3 顆：解除框/壓暗、脈動平滑回 1.0、單顆閃光，剩餘欄位正常停輪 */
  private async finishAnticipationComplete(
    controller: AnticipationController,
    grid: Cell[][],
    bet: number,
    completedCol: number,
    cells: Cell[],
  ): Promise<void> {
    const completeState = controller.getViewState();
    this.reelView?.syncAnticipation(completeState);
    this.handleAnticipationAudio(completeState);
    const scatterRows: number[] = [];
    for (let row = 0; row < cells.length; row += 1) {
      if (cells[row]?.symbol === 'SCATTER') {
        scatterRows.push(row);
      }
    }
    if (scatterRows.length > 0) {
      // 第 3 顆停穩當下：只閃該顆 SCATTER（單顆閃光）
      this.reelView?.flashScatterCells(completedCol, [scatterRows[0]]);
    }
    // 剩餘欄位正常停輪（不再期待），全部停穩後才走既有觸發／再觸發橫幅流程
    await this.stopRemainingColumns(controller, grid, bet, completedCol + 1);
  }

  private async stopRemainingColumns(
    controller: AnticipationController,
    grid: Cell[][],
    bet: number,
    startCol: number,
  ): Promise<void> {
    const profile = this.speedProfile;
    const promises: Promise<void>[] = [];
    for (let col = startCol; col < BOARD_COLUMNS; col += 1) {
      if (this.quickStopRequested) {
        break;
      }
      if (col > startCol) {
        await this.runTimed(profile.stopStaggerMs, () => {}, true);
        if (this.quickStopRequested) {
          break;
        }
      }
      const cells = grid[col] ?? [];
      const stopPromise = this.reelView?.stopColumn(col, cells, bet, profile.stopAnimMs) ?? Promise.resolve();
      promises.push(
        stopPromise.then(() => {
          if (!this.quickStopRequested) {
            controller.onColumnSettled(col, cells, 0);
          }
        }),
      );
    }
    await Promise.all(promises);
  }

  /** 急停立即落位（共用同一個 Promise，重複點擊不重播） */
  private startQuickStop(grid: Cell[][], bet: number): Promise<void> {
    if (this.quickStopPromise) {
      return this.quickStopPromise;
    }
    // 急停：立即結束期待延長、清除框/壓暗/脈動、取消接棒計時器，全部欄位直接落位到 grid
    // 音效：急停只停期待音；5 欄同幀合併單次停輪音
    this.audio.stopAnticipation();
    this.audio.reelQuickStop();
    this.anticipation?.onQuickStop();
    const promise = this.reelView?.snapToResult(grid, bet) ?? Promise.resolve();
    this.quickStopPromise = promise;
    return promise;
  }

  private async presentSpinResult(result: SpinResult, bet: number): Promise<void> {
    let displayedWin = 0;
    this.setShownWin(0);
    const lineWins = result.lineWins;
    let lineSum = 0;
    let shownCells: [number, number][] = [];
    for (const win of lineWins) {
      lineSum += win.amount;
    }

    if (lineWins.length > 0) {
      for (let i = 0; i < lineWins.length; i += 1) {
        if (this.skipRequested) {
          break;
        }
        const win = lineWins[i];
        // 逐線輪播：只亮該線符號（原亮度＋脈動），其餘明顯壓暗
        this.reelView?.presentWinningCells(win.cells);
        this.showLineWin(
          `第 ${win.lineIndex + 1} 線 ${SYMBOL_LABELS[win.symbol]} ×${win.count}  +${formatIntegerAmount(win.amount)}`,
        );
        const from = displayedWin;
        const to = displayedWin + win.amount;
        await this.animateCount(from, to, this.speedProfile.lineWinCountMs, (value) => {
          displayedWin = value;
          this.setShownWin(value);
          if (!this.skipRequested) {
            this.audio.lineCountTick(win.amount);
          }
        });
        if (this.skipRequested) {
          displayedWin = to;
          this.setShownWin(displayedWin);
          break;
        }
        await this.runTimed(this.speedProfile.lineWinGapMs, () => {}, true);
      }
      for (const win of lineWins) {
        for (const [col, row] of win.cells) {
          shownCells.push([col, row]);
        }
      }
      // 全亮階段：全部中獎線符號一起亮＋脈動，非中獎符號維持壓暗
      this.reelView?.presentWinningCells(shownCells);
      this.showLineWin(`共 ${lineWins.length} 線中獎 +${formatIntegerAmount(lineSum)}`);
    }

    if (this.skipRequested) {
      this.finishWinPresentation(result);
      return;
    }

    if (result.collectedMoney > 0) {
      const moneyCells = this.findCells(result.grid, 'MONEY');
      shownCells = shownCells.concat(moneyCells);
      this.reelView?.presentWinningCells(shownCells);
      const from = displayedWin;
      const target = displayedWin + result.collectedMoney;
      const count = Math.max(1, moneyCells.length);
      const flyMs = this.speedProfile.moneyFlyMs;
      const staggerMs = this.speedProfile.moneyStaggerMs;
      const totalMs = flyMs + (count - 1) * staggerMs;
      const spawned = new Array<boolean>(moneyCells.length).fill(false);
      await this.runTimed(
        totalMs,
        (p) => {
          const elapsed = p * totalMs;
          // 跳過時不再生出舊星幣與其抵達 callback
          if (!this.skipRequested) {
            for (let i = 0; i < moneyCells.length; i += 1) {
              if (!spawned[i] && elapsed >= i * staggerMs) {
                spawned[i] = true;
                const [col, row] = moneyCells[i];
                const view = this.reelView?.getSymbolView(col, row);
                if (view) {
                  // 星幣只做抵達音：飛行途中無聲，抵達才播並加進度
                  this.flyMoneyCoin(view.node, flyMs, () => {
                    this.handleMoneyCoinArrived();
                    this.audio.coinArrive();
                  });
                }
              }
            }
          }
          const eased = 1 - Math.pow(1 - p, 3);
          displayedWin = countUpIntegerValue(from, target, eased);
          this.setShownWin(displayedWin);
        },
        true,
      );
      if (this.skipRequested) {
        displayedWin = target;
        this.setShownWin(displayedWin);
      }
    }

    if (this.skipRequested) {
      this.finishWinPresentation(result);
      return;
    }

    if (result.scatterCount >= 3) {
      const scatterCells = this.findCells(result.grid, 'SCATTER');
      shownCells = shownCells.concat(scatterCells);
      this.reelView?.presentWinningCells(shownCells);
      if (result.scatterWin > 0) {
        this.showLineWin(`SCATTER ×${result.scatterCount}  +${formatIntegerAmount(result.scatterWin)}`);
        const from = displayedWin;
        const to = displayedWin + result.scatterWin;
        await this.animateCount(from, to, this.speedProfile.scatterCountMs, (value) => {
          displayedWin = value;
          this.setShownWin(value);
        });
        if (this.skipRequested) {
          displayedWin = to;
          this.setShownWin(displayedWin);
        }
      }
    }

    if (this.skipRequested) {
      this.finishWinPresentation(result);
      return;
    }

    this.finishWinPresentation(result);

    if (bet > 0 && result.totalWin > 0) {
      if (result.totalWin >= bet * MEGA_WIN_THRESHOLD) {
        await this.showBigWinBanner('MEGA WIN', result.totalWin);
      } else if (result.totalWin >= bet * BIG_WIN_THRESHOLD) {
        await this.showBigWinBanner('BIG WIN', result.totalWin);
      }
    }
  }

  private finishWinPresentation(result: SpinResult): void {
    this.setShownWin(result.totalWin);
    this.displayModel.setRoundWinShown(result.totalWin);
    const winningCells = this.collectWinningCells(result);
    if (winningCells.length > 0) {
      this.reelView?.presentWinningCells(winningCells);
    } else {
      this.reelView?.clearHighlights();
    }
    if (result.totalWin > 0) {
      this.showLineWin(`本局贏分 +${formatIntegerAmount(result.totalWin)}`);
    } else {
      this.hideLineWin();
    }
  }

  /** 本局全部中獎格（連線＋Scatter＋收集到的星幣），供全亮階段維持中獎亮、其餘壓暗 */
  private collectWinningCells(result: SpinResult): [number, number][] {
    const seen = new Set<string>();
    const out: [number, number][] = [];
    const add = (col: number, row: number): void => {
      const key = `${col},${row}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push([col, row]);
      }
    };
    for (const win of result.lineWins) {
      for (const [col, row] of win.cells) {
        add(col, row);
      }
    }
    if (result.scatterCount >= 3) {
      for (const [col, row] of this.findCells(result.grid, 'SCATTER')) {
        add(col, row);
      }
    }
    if (result.collectedMoney > 0) {
      for (const [col, row] of this.findCells(result.grid, 'MONEY')) {
        add(col, row);
      }
    }
    return out;
  }

  private findCells(grid: Cell[][], symbol: SymbolId): [number, number][] {
    const out: [number, number][] = [];
    for (let col = 0; col < grid.length; col += 1) {
      for (let row = 0; row < (grid[col]?.length ?? 0); row += 1) {
        if (grid[col][row].symbol === symbol) {
          out.push([col, row]);
        }
      }
    }
    return out;
  }

  private async showBigWinBanner(title: string, amount: number): Promise<void> {
    // 大獎沿用既有門檻事件（BIG_WIN_THRESHOLD／MEGA_WIN_THRESHOLD）觸發
    this.audio.bigWin(title === 'MEGA WIN');
    if (this.bannerTitle) {
      this.bannerTitle.string = title;
    }
    if (this.bannerHint) {
      this.bannerHint.string = '點擊或按空白鍵跳過';
    }
    if (this.bannerAmount) {
      this.bannerAmount.string = formatIntegerAmount(0);
    }
    if (this.bannerOverlay) {
      this.bannerOverlay.active = true;
    }
    await this.animateCount(0, amount, this.speedProfile.bigWinCountMs, (value) => {
      if (this.bannerAmount) {
        this.bannerAmount.string = formatIntegerAmount(value);
      }
    });
    if (this.bannerAmount) {
      this.bannerAmount.string = formatIntegerAmount(amount);
    }
    await this.runTimed(this.speedProfile.bigWinHoldMs, () => {}, true);
    this.hideBanner();
  }

  private async showBanner(title: string, amountText: string, hint: string, durationMs: number): Promise<void> {
    if (this.bannerTitle) {
      this.bannerTitle.string = title;
    }
    if (this.bannerAmount) {
      this.bannerAmount.string = amountText;
    }
    if (this.bannerHint) {
      this.bannerHint.string = hint;
    }
    if (this.bannerOverlay) {
      this.bannerOverlay.active = true;
    }
    await this.runTimed(durationMs, () => {}, true);
    this.hideBanner();
  }

  private hideBanner(): void {
    if (this.bannerOverlay) {
      this.bannerOverlay.active = false;
    }
  }

  private animateCount(
    from: number,
    to: number,
    durationMs: number,
    setter: (value: number) => void,
  ): Promise<void> {
    if (durationMs <= 0 || from === to) {
      setter(countUpIntegerValue(from, to, 1));
      return Promise.resolve();
    }
    return this.runTimed(
      durationMs,
      (p) => {
        const eased = 1 - Math.pow(1 - p, 3);
        setter(countUpIntegerValue(from, to, eased));
      },
      true,
    );
  }

  private runTimed(durationMs: number, onProgress: (p: number) => void, skippable = true): Promise<void> {
    if (durationMs <= 0 || (skippable && (this.skipRequested || this.quickStopRequested))) {
      onProgress(1);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.activeTimed = {
        elapsed: 0,
        duration: durationMs,
        onProgress,
        resolve,
        skippable,
      };
    });
  }

  private finishActiveTimed(): void {
    const task = this.activeTimed;
    if (!task) {
      return;
    }
    this.activeTimed = null;
    task.onProgress(1);
    task.resolve();
  }

  private flyMoneyCoin(fromNode: Node, durationMs: number, onArrived?: () => void): void {
    const frame = this.symbolLibrary?.money ?? null;
    const canvasUi = this.node.getComponent(UITransform);
    const winNode = this.topBar?.winLabel?.node ?? null;
    if (!frame || !canvasUi || !winNode) {
      return;
    }
    const fromLocal = canvasUi.convertToNodeSpaceAR(fromNode.worldPosition);
    const toLocal = canvasUi.convertToNodeSpaceAR(winNode.worldPosition);
    const coin = new Node('FlyCoin');
    coin.layer = Layers.Enum.UI_2D;
    const ui = coin.addComponent(UITransform);
    ui.setContentSize(72, 72);
    const sprite = coin.addComponent(Sprite);
    sprite.spriteFrame = frame;
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    const sorting = coin.addComponent(Sorting2D);
    sorting.sortingLayer = 0;
    sorting.sortingOrder = 350;
    this.node.addChild(coin);
    coin.setPosition(fromLocal.x, fromLocal.y, 0);
    const flight = tween(coin)
      .to(
        durationMs / 1000,
        { position: new Vec3(toLocal.x, toLocal.y, 0), scale: new Vec3(0.45, 0.45, 1) },
        { easing: 'quadIn' },
      )
      .call(() => {
        this.removeActiveCoin(coin);
        if (coin.isValid) {
          coin.destroy();
        }
        onArrived?.();
      })
      .start();
    this.activeCoins.push({ node: coin, tween: flight });
  }

  private removeActiveCoin(node: Node): void {
    this.activeCoins = this.activeCoins.filter((entry) => entry.node !== node);
  }

  /** 跳過／中斷時取消飛行中的星幣與其抵達 callback，避免舊 callback 覆蓋最終值 */
  private cancelActiveCoins(): void {
    for (const entry of this.activeCoins) {
      entry.tween.stop();
      if (entry.node.isValid) {
        entry.node.destroy();
      }
    }
    this.activeCoins = [];
  }

  private handleMoneyCoinArrived(): void {
    if (this.displayModel.onMoneyCoinArrived()) {
      this.syncPanelUi();
    }
  }

  /** 跳過演出：一次同步最終值並取消所有延遲 callback */
  private flushDisplayForSkip(): void {
    this.cancelActiveCoins();
    this.displayModel.flushFinalForSkip();
    this.topBar?.setWin(this.displayModel.shown.win);
    this.syncPanelUi();
  }

  private setShownWin(value: number): void {
    this.displayModel.setSpinWinDisplayed(value);
    this.topBar?.setWin(this.displayModel.shown.win);
    this.syncPanelUi();
  }

  private setKnownBalance(value: number): void {
    this.knownBalance = value;
    this.topBar?.setBalance(value);
    this.displayModel.applyBalance(value);
  }

  private syncPanelUi(): void {
    const info = this.displayModel.getPanelInfo();
    const key = info ? `${info.remaining}|${info.multiplier}|${info.progress}|${info.totalWin}` : 'hidden';
    if (key === this.lastPanelKey) {
      return;
    }
    this.lastPanelKey = key;
    if (!info) {
      this.lastPanelMultiplier = null;
      this.freeGamePanel?.setInfo(null);
      return;
    }
    // 倍率實際更新（演出後）才播音；初次顯示不播
    if (this.lastPanelMultiplier !== null && info.multiplier > this.lastPanelMultiplier) {
      this.audio.multiplierUpgrade();
    }
    this.lastPanelMultiplier = info.multiplier;
    this.freeGamePanel?.setInfo({
      remaining: info.remaining,
      multiplier: info.multiplier,
      progress: info.progress,
      totalWin: info.totalWin,
      active: true,
    });
  }

  private showLineWin(text: string): void {
    if (this.lineWinLabel) {
      this.lineWinLabel.string = text;
      this.lineWinLabel.node.active = true;
    }
  }

  private hideLineWin(): void {
    if (this.lineWinLabel) {
      this.lineWinLabel.node.active = false;
      this.lineWinLabel.string = '';
    }
  }

  private showToast(text: string): void {
    if (this.toastLabel) {
      this.toastLabel.string = text;
    }
    if (this.toastNode) {
      this.toastNode.active = true;
    }
    this.toastHideAt = Date.now() + SPEED_PROFILES[this.liveSpeedTier].toastMs;
  }

  private applyStateUi(state: AppState): void {
    const busy = state !== 'IDLE';
    const startText = state === 'REQUESTING' || state === 'SPINNING' ? '停止' : busy ? '跳過' : '開始';
    this.controlBar?.setBusy(busy, startText);
    if (this.skipCatcher) {
      this.skipCatcher.active = busy;
    }
  }

  private transition(next: AppState): void {
    if (this.stateMachine.getState() === next) {
      return;
    }
    const ok = this.stateMachine.transition(next);
    if (!ok) {
      console.warn(`[Slot53App] 狀態轉移不允許 ${this.stateMachine.getState()} -> ${next}`);
    }
  }

  /** 這一轉鎖定的加速檔位設定（集中由 common/speedTiers 提供，不在各階段乘係數） */
  private get speedProfile(): SpeedProfile {
    return SPEED_PROFILES[this.spinSpeedTier];
  }

  private takeDebugScenario(): DebugScenario | undefined {
    if (this.debugScenarios.length === 0) {
      return undefined;
    }
    return this.debugScenarios.shift();
  }

  private readQueryParams(): Record<string, string> {
    const loc = (globalThis as { location?: { search?: string } }).location;
    const search = loc && loc.search ? loc.search : '';
    const out: Record<string, string> = {};
    if (!search) {
      return out;
    }
    const query = search.startsWith('?') ? search.slice(1) : search;
    for (const pair of query.split('&')) {
      if (!pair) {
        continue;
      }
      const idx = pair.indexOf('=');
      const key = idx >= 0 ? pair.slice(0, idx) : pair;
      const raw = idx >= 0 ? pair.slice(idx + 1) : '';
      try {
        out[decodeURIComponent(key)] = decodeURIComponent(raw);
      } catch {
        out[key] = raw;
      }
    }
    return out;
  }

  private openHelp(): void {
    if (!this.helpOverlay || this.helpOverlay.isOpen()) {
      return;
    }
    if (this.autoActive) {
      // 開啟說明頁＝停止自動：取消等待；若正在轉動／演出，等本局結束回 IDLE 再開
      this.stopAutoMode();
      if (this.stateMachine.getState() !== 'IDLE') {
        this.pendingHelpOpen = true;
        return;
      }
    }
    if (this.stateMachine.getState() !== 'IDLE') {
      return;
    }
    this.controlBar?.setInteractionLocked(true);
    this.helpOverlay.open();
  }

  private changeBet(delta: number): void {
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    if (this.stateMachine.getState() !== 'IDLE' || this.freeGameActive || this.autoActive) {
      return;
    }
    const nextIndex = this.betIndex + delta;
    if (nextIndex < 0 || nextIndex >= BET_LEVELS.length) {
      return;
    }
    this.betIndex = nextIndex;
    this.currentBet = BET_LEVELS[nextIndex];
    this.displayBet = this.currentBet;
    this.syncBet();
  }

  private syncBet(): void {
    const atMin = this.betIndex <= 0;
    const atMax = this.betIndex >= BET_LEVELS.length - 1;
    this.topBar?.setBet(this.displayBet);
    if (this.betInfoBetLabel) {
      this.betInfoBetLabel.string = formatAmount(this.displayBet);
    }
    if (this.betInfoLineBetLabel) {
      this.betInfoLineBetLabel.string = formatAmount(this.displayBet / LINE_BET_DIVISOR);
    }
    this.controlBar?.setBetDisplay(this.displayBet, atMin, atMax);
  }

  private handleAutoPress(): void {
    if (this.helpOverlay?.isOpen()) {
      return;
    }
    if (this.autoActive) {
      // 手動停止：取消等待與後續自動局；已開始的這一局照常演完
      this.stopAutoMode();
      return;
    }
    if (this.stateMachine.getState() !== 'IDLE') {
      return;
    }
    if (this.knownBalance < this.currentBet) {
      this.showToast('餘額不足');
      return;
    }
    this.autoActive = true;
    this.controlBar?.setAutoActive(true);
    void this.startBaseSpin();
  }

  /** 停止自動模式（不動正在進行的這一局演出；狀態機守衛避免額外啟動） */
  private stopAutoMode(): void {
    this.autoActive = false;
    this.cancelAutoWait();
    this.controlBar?.setAutoActive(false);
  }

  private cancelAutoWait(): void {
    this.autoWaitPending = false;
    this.autoWaitRemainingMs = 0;
  }

  private createDebugPanel(): void {
    if (!shouldShowDebugPanel(this.debugAccess.hostname, this.debugAccess.isPreview, this.debugAccess.debugParam)) {
      return;
    }
    this.debugPanel = new DebugPanel({
      getSnapshot: () => ({
        state: this.stateMachine.getState(),
        balance: this.knownBalance,
        bet: this.displayBet,
        seed: this.debugSeed,
        speedTier: this.liveSpeedTier,
        autoActive: this.autoActive,
        freeGameActive: this.freeGameActive,
        queue: [...this.debugScenarios],
      }),
      setSeed: (value) => this.debugSetSeed(value),
      queueScenario: (scenario) => {
        this.debugScenarios.push(scenario);
      },
      removeScenario: (index) => {
        if (index >= 0 && index < this.debugScenarios.length) {
          this.debugScenarios.splice(index, 1);
        }
      },
      clearScenarios: () => {
        this.debugScenarios = [];
      },
      addCredits: (amount) => {
        void this.debugAddCredits(amount);
      },
      setSpeedTier: (tier) => this.controlBar?.setSpeedTier(tier),
      toggleAuto: () => this.handleAutoPress(),
    }, this.debugAccess);
  }

  private debugSetSeed(seedValue: number): void {
    if (this.stateMachine.getState() !== 'IDLE') {
      this.showToast('請待本局結束再套用種子');
      return;
    }
    const normalized = seedValue >>> 0;
    this.debugSeed = normalized;
    this.server.setSeed(normalized);
    this.showToast(`已套用種子 ${normalized}`);
  }

  private async debugAddCredits(amount: number): Promise<void> {
    if (this.stateMachine.getState() !== 'IDLE' || this.helpOverlay?.isOpen()) {
      this.showToast('請待本局結束再加點');
      return;
    }
    try {
      const result = await this.server.addCredits(amount);
      this.setKnownBalance(result.balance);
      this.showToast(`已加點 +${formatAmount(amount)}`);
      this.debugPanel?.refresh();
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : '加點失敗');
    }
  }

  /** 單局（含免費遊戲與所有橫幅）完全結束回到 IDLE 後，依目前速度檔位排下一局 */
  private scheduleAutoNext(): void {
    if (!this.autoActive) {
      return;
    }
    if (this.helpOverlay?.isOpen()) {
      this.stopAutoMode();
      return;
    }
    if (this.stateMachine.getState() !== 'IDLE') {
      return;
    }
    if (this.knownBalance < this.currentBet) {
      this.stopAutoMode();
      this.showToast('餘額不足');
      return;
    }
    this.autoWaitRemainingMs = SPEED_PROFILES[this.liveSpeedTier].autoNextSpinGapMs;
    this.autoWaitPending = true;
  }
}

function buildDemoGrid(): Cell[][] {
  const rowSymbols: SymbolId[][] = [
    ['PLANET', 'SHIP', 'ROVER', 'DRILL', 'CRYSTAL'],
    ['GOLD', 'SILVER', 'COPPER', 'WILD', 'SCATTER'],
    ['MONEY', 'PLANET', 'SHIP', 'ROVER', 'MONEY'],
  ];
  const grid: Cell[][] = [];
  for (let col = 0; col < BOARD_COLUMNS; col += 1) {
    const column: Cell[] = [];
    for (let row = 0; row < BOARD_ROWS; row += 1) {
      const symbol = rowSymbols[row][col];
      if (symbol === 'MONEY') {
        column.push({
          symbol: 'MONEY',
          moneyMultiplier: row === 2 && col === 0 ? 5 : 1,
        });
      } else {
        column.push({ symbol });
      }
    }
    grid.push(column);
  }
  return grid;
}
