// 模擬腳本：跑 10 萬局基本局（含其觸發的免費局），輸出命中率、免費觸發率、RTP
// 執行：npm run simulate
import { DEFAULT_BET } from '../assets/scripts/slot53/config';
import { Slot53Server } from '../assets/scripts/server/slot53Server';

const BASE_SPIN_COUNT = 100_000;
const BET = DEFAULT_BET;
const SEED = 20261223;

function pct(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

async function main(): Promise<void> {
  const server = new Slot53Server({
    seed: SEED,
    delayMinMs: 0,
    delayMaxMs: 0,
  });

  let baseSpins = 0;
  let totalSpins = 0;
  let freeSpinsPlayed = 0;
  let totalBet = 0;
  let totalWin = 0;
  let baseWin = 0;
  let freeWin = 0;
  let lineHitBase = 0;
  let anyWinBase = 0;
  let collectBase = 0;
  let freeTriggers = 0;
  let retriggers = 0;
  let maxMultiplier = 1;
  let inFree = false;

  while (baseSpins < BASE_SPIN_COUNT || inFree) {
    const wasFree = inFree;
    const result = await server.spin({ bet: BET });
    totalSpins += 1;
    totalWin += result.totalWin;

    if (wasFree) {
      freeSpinsPlayed += 1;
      freeWin += result.totalWin;
    } else {
      baseSpins += 1;
      totalBet += BET;
      baseWin += result.totalWin;
      if (result.lineWins.length > 0) {
        lineHitBase += 1;
      }
      if (result.totalWin > 0) {
        anyWinBase += 1;
      }
      if (result.collectedMoney > 0) {
        collectBase += 1;
      }
    }

    if (result.freeGame.triggered) {
      freeTriggers += 1;
    }
    if (result.freeGame.retriggered) {
      retriggers += 1;
    }
    if (result.multiplier > maxMultiplier) {
      maxMultiplier = result.multiplier;
    }
    inFree = result.freeGame.active;
  }

  const rtp = totalBet > 0 ? totalWin / totalBet : 0;
  const baseRtp = totalBet > 0 ? baseWin / totalBet : 0;
  const freeRtp = totalBet > 0 ? freeWin / totalBet : 0;

  console.log('=== 5×3 老虎機模擬（基本局 10 萬局，含免費局）===');
  console.log(`種子: ${SEED}  每局下注: ${BET}`);
  console.log(`基本局數: ${baseSpins}`);
  console.log(`總局數（含免費局）: ${totalSpins}`);
  console.log(`免費局數: ${freeSpinsPlayed}`);
  console.log(`基本局總下注: ${totalBet}`);
  console.log(`總派彩: ${totalWin.toFixed(2)}`);
  console.log(`連線命中率（基本局有 lineWins）: ${pct(lineHitBase / baseSpins)}`);
  console.log(`任意中獎率（基本局 totalWin > 0）: ${pct(anyWinBase / baseSpins)}`);
  console.log(`MONEY 收集率（基本局有收集）: ${pct(collectBase / baseSpins)}`);
  console.log(`免費觸發次數（基本局）: ${freeTriggers}`);
  console.log(`免費觸發率（每基本局）: ${pct(freeTriggers / baseSpins)}（約每 ${(baseSpins / Math.max(1, freeTriggers)).toFixed(1)} 局觸發一次）`);
  console.log(`免費再觸發次數: ${retriggers}`);
  console.log(`平均每次觸發免費局數: ${(freeSpinsPlayed / Math.max(1, freeTriggers)).toFixed(2)}`);
  console.log(`最高套用倍率: ×${maxMultiplier}`);
  console.log(`基本局派彩 RTP: ${pct(baseRtp)}`);
  console.log(`免費局派彩 RTP: ${pct(freeRtp)}`);
  console.log(`RTP 估計: ${pct(rtp)}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
