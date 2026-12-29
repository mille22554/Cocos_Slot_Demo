// 假後端對外介面形狀（與規格一致）
import type { SymbolId } from '../common/slot53Config';

// debug 強制情境：由假後端生成對應盤面
export type DebugScenario = 'trigger-free' | 'big-win' | 'wild-collect' | 'retrigger';

export interface Cell {
  symbol: SymbolId;
  // 只有 MONEY 會有值：該格的金額倍數
  moneyMultiplier?: number;
}

export interface SpinRequest {
  bet: number; // 總下注（免費局會被忽略，沿用觸發當局下注）
  debugScenario?: DebugScenario; // 僅本機／編輯器預覽的 debug 模式有效；公開站台執行期忽略
}

export interface LineWin {
  lineIndex: number; // 0-9
  symbol: SymbolId;
  count: number; // 3/4/5
  amount: number; // 已乘本局倍率（免費局倍率套用到連線派彩）
  cells: [number, number][]; // [欄, 列]，供前端高亮
}

export interface FreeGameInfo {
  active: boolean;
  remaining: number; // 剩餘免費次數（本局扣掉後）
  totalWin: number; // 本輪免費遊戲累積派彩（含倍率調整後的實際派彩）
  progress: number; // 收集進度 0 到（門檻−1，v1.1 為 0-5；滿 6 升級後歸零）；免費結束局回傳該局計算值
  triggered: boolean; // 本局觸發
  retriggered: boolean; // 本局再觸發
  justEnded: boolean; // 本局是最後一次免費遊戲
}

export interface SpinResult {
  grid: Cell[][]; // grid[欄][列]，列 0 為最上排
  lineWins: LineWin[];
  scatterCount: number;
  scatterWin: number; // 已乘本局倍率（免費局倍率套用到 Scatter 派彩）
  collectedMoney: number; // 本局收集到的金錢符號總額：未乘倍率，即實際派彩（v1.1）
  multiplier: number; // 本局套用的倍率（基本局為 1；只套用於連線與 Scatter）
  totalWin: number; // 本局總派彩 = lineWins 合計 + scatterWin + collectedMoney
  balanceAfter: number;
  // 免費結束局（justEnded=true）的 progress 回傳該局計算值；假後端內部立即重置，
  // 下一局基本局回傳 multiplier=1、progress=0。
  freeGame: FreeGameInfo;
}

export interface SessionSnapshot {
  balance: number;
  freeGame: {
    active: boolean;
    remaining: number;
    multiplier: number;
    progress: number;
    totalWin: number;
    bet: number; // 免費局鎖定下注；非免費局為 0
  };
}

export interface AddCreditsResult {
  balance: number;
}

// 假後端對外操作介面（前端只透過這個介面取得結果與加點）
export interface Slot53Backend {
  spin(request: SpinRequest): Promise<SpinResult>;
  addCredits(amount?: number): Promise<AddCreditsResult>;
  getSnapshot(): SessionSnapshot;
  setSeed(seed: number): void;
}
