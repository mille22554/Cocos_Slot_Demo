// 5×3 老虎機假後端：持有 session 狀態（餘額、免費遊戲），前端只送下注意圖
import {
  BET_LEVELS,
  INITIAL_BALANCE,
  SIM_DELAY_MAX_MS,
  SIM_DELAY_MIN_MS,
  TOPUP_AMOUNT,
} from '../common/slot53Config';
import type {
  AddCreditsResult,
  DebugScenario,
  FreeGameInfo,
  SessionSnapshot,
  Slot53Backend,
  SpinRequest,
  SpinResult,
} from './types';
import type { Cell } from './types';
import { Slot53Error } from './errors';
import { Rng, defaultSeed } from './rng';
import { Wallet } from './wallet';
import { FreeGameState } from './freeGameState';
import { evaluateGrid } from './evaluator';
import type { GridEvaluation } from './evaluator';
import { generateGrid } from './grid';
import { applyDebugScenario } from './debugScenarios';

export interface Slot53ServerOptions {
  seed?: number;
  debugMode?: boolean;
  delayMinMs?: number;
  delayMaxMs?: number;
  initialBalance?: number; // 預設 INITIAL_BALANCE，測試可覆寫
}

export class Slot53Server implements Slot53Backend {
  private rng: Rng;
  private wallet: Wallet;
  private freeGame: FreeGameState;
  private debugMode: boolean;
  private delayMinMs: number;
  private delayMaxMs: number;
  private pendingDelays = new Set<() => void>();

  constructor(options: Slot53ServerOptions = {}) {
    this.rng = new Rng(options.seed ?? defaultSeed());
    this.wallet = new Wallet(options.initialBalance ?? INITIAL_BALANCE);
    this.freeGame = new FreeGameState();
    this.debugMode = options.debugMode ?? false;
    this.delayMinMs = options.delayMinMs ?? SIM_DELAY_MIN_MS;
    this.delayMaxMs = options.delayMaxMs ?? SIM_DELAY_MAX_MS;
  }

  setSeed(seed: number): void {
    this.rng = new Rng(seed);
  }

  getSnapshot(): SessionSnapshot {
    const free = this.freeGame.snapshot();
    return {
      balance: this.wallet.getBalance(),
      freeGame: {
        active: free.active,
        remaining: free.remaining,
        multiplier: free.multiplier,
        progress: free.progress,
        totalWin: free.totalWin,
        bet: free.bet,
      },
    };
  }

  async addCredits(amount: number = TOPUP_AMOUNT): Promise<AddCreditsResult> {
    await this.waitDelay();
    this.wallet.addCredits(amount);
    return { balance: this.wallet.getBalance() };
  }

  async spin(request: SpinRequest): Promise<SpinResult> {
    await this.waitDelay();

    const isFreeSpin = this.freeGame.isActive();
    const scenario: DebugScenario | undefined = this.debugMode ? request.debugScenario : undefined;
    if (scenario === 'retrigger' && !isFreeSpin) {
      throw new Slot53Error('INVALID_DEBUG_SCENARIO', '「再觸發」情境僅限免費遊戲中使用');
    }

    const totalBet = isFreeSpin ? this.freeGame.bet : request.bet;

    if (!isFreeSpin) {
      if (!BET_LEVELS.includes(totalBet)) {
        throw new Slot53Error('INVALID_BET', '無效的下注檔位');
      }
      if (!this.wallet.canAfford(totalBet)) {
        throw new Slot53Error('INSUFFICIENT_BALANCE', '餘額不足');
      }
      // 基本局：驗證通過後先扣款，再生成盤面與判定
      this.wallet.debit(totalBet);
    }

    const grid = generateGrid(this.rng);
    if (scenario) {
      applyDebugScenario(grid, scenario, isFreeSpin);
    }

    if (isFreeSpin) {
      return this.resolveFreeSpin(grid, totalBet);
    }
    return this.resolveBaseSpin(grid, totalBet);
  }

  private resolveBaseSpin(grid: Cell[][], totalBet: number): SpinResult {
    const evaluation = evaluateGrid(grid, totalBet, 1, false);

    let freeGameInfo: FreeGameInfo = {
      active: false,
      remaining: 0,
      totalWin: 0,
      progress: 0,
      triggered: false,
      retriggered: false,
      justEnded: false,
    };

    if (evaluation.freeSpinsAwarded > 0) {
      this.freeGame.start(evaluation.freeSpinsAwarded, totalBet);
      freeGameInfo = {
        active: true,
        remaining: this.freeGame.remaining,
        totalWin: 0,
        progress: 0,
        triggered: true,
        retriggered: false,
        justEnded: false,
      };
    }

    this.wallet.credit(evaluation.totalWin);

    return this.buildResult(grid, evaluation, 1, freeGameInfo);
  }

  private resolveFreeSpin(grid: Cell[][], totalBet: number): SpinResult {
    // 本局套用「本局開始時」的倍率；本局收集造成的升級下一局才生效
    const multiplierAtSpin = this.freeGame.multiplier;
    const evaluation = evaluateGrid(grid, totalBet, multiplierAtSpin, true);

    this.freeGame.consumeSpin();
    this.freeGame.recordMoney(evaluation.collectedCount);
    this.freeGame.accumulate(evaluation.totalWin);

    let retriggered = false;
    if (evaluation.freeSpinsAwarded > 0) {
      this.freeGame.addRetrigger(evaluation.freeSpinsAwarded);
      retriggered = true;
    }

    const remaining = this.freeGame.remaining;
    const progress = this.freeGame.progress;
    const roundTotalWin = this.freeGame.totalWin;
    const active = remaining > 0;
    const justEnded = remaining === 0;

    if (justEnded) {
      // 免費遊戲結束，內部狀態重置（倍率、進度歸零）
      this.freeGame.end();
    }

    this.wallet.credit(evaluation.totalWin);

    const freeGameInfo: FreeGameInfo = {
      active,
      remaining,
      totalWin: roundTotalWin,
      progress,
      triggered: false,
      retriggered,
      justEnded,
    };

    return this.buildResult(grid, evaluation, multiplierAtSpin, freeGameInfo);
  }

  private buildResult(
    grid: Cell[][],
    evaluation: GridEvaluation,
    multiplier: number,
    freeGame: FreeGameInfo,
  ): SpinResult {
    return {
      grid,
      lineWins: evaluation.lineWins,
      scatterCount: evaluation.scatterCount,
      scatterWin: evaluation.scatterWin,
      collectedMoney: evaluation.collectedMoney,
      multiplier,
      totalWin: evaluation.totalWin,
      balanceAfter: this.wallet.getBalance(),
      freeGame,
    };
  }

  /** 急停用：立即結束目前模擬中的回應延遲（沒有 pending 時無事發生） */
  hurryDelay(): void {
    for (const finish of Array.from(this.pendingDelays)) {
      finish();
    }
  }

  private waitDelay(): Promise<void> {
    const min = Math.min(this.delayMinMs, this.delayMaxMs);
    const max = Math.max(this.delayMinMs, this.delayMaxMs);
    // 延遲用 Math.random，不消耗種子化 RNG，確保同種子盤面序列不變
    const ms = Math.round(min + Math.random() * (max - min));
    if (ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
        }
        this.pendingDelays.delete(finish);
        resolve();
      };
      timer = setTimeout(finish, ms);
      this.pendingDelays.add(finish);
    });
  }
}
