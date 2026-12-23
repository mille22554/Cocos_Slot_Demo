# 星礦工坊 Star Ore Workshop — 5×3 老虎機 Demo

Cocos Creator 3.8.8 + TypeScript 的 5 欄 × 3 列老虎機 Demo（太空採礦主題）。

核心架構：**假後端決定結果，前端只播演出。**
前端只送出下注意圖，盤面、派彩、免費遊戲、錢包餘額全部由 `assets/scripts/server/` 的假後端產生並回傳；前端不自行計算中獎、不自行加減餘額。

## 目錄結構

```
assets/scripts/
  common/    共用：設定檔（slot53Config.ts）、狀態機基底、事件
  server/    假後端：RNG、盤面生成、判定、錢包、免費遊戲狀態（禁止 import cc，不依賴 slot53/）
  slot53/    本款前端演出（目前尚未建立，畫面留待後續步驟）
tests/       純邏輯與假後端測試（Node 執行，不依賴 Cocos）
docs/        規格文件（實作以 docs/SPEC-slot53.md 為準）
```

### 設定檔（單一來源）

- `assets/scripts/common/slot53Config.ts`：符號、賠付、權重、10 條連線、Scatter 獎項、MONEY 倍數權重、進度門檻、倍率上限、下注檔位、初始餘額、大獎門檻等。
- 前端、假後端與測試共用同一份設定，不另外寫死第二份；`server/` 不 import `slot53/` 底下任何檔案。

### 假後端模組

- `rng.ts`：mulberry32 可種子化 RNG（預設種子 `Date.now()`）
- `grid.ts`：盤面生成（每格依權重表獨立抽符號；MONEY 再抽金額倍數）
- `evaluator.ts`：連線判定、Scatter 判定、MONEY 收集判定（純函式）
- `freeGameState.ts`：免費遊戲剩餘次數／倍率／進度／累積派彩
- `wallet.ts`：餘額、扣款、派彩、加點
- `debugScenarios.ts`：debug 強制情境盤面生成
- `slot53Server.ts`：session 狀態持有者，提供 `spin()`／`addCredits()`／`getSnapshot()`；模擬延遲 150–400ms，Promise 回傳
- `types.ts`：`SpinRequest`／`SpinResult`／`LineWin` 等介面形狀

## 玩法規則摘要（v1.1 最終數值）

- 5 欄 × 3 列、10 條連線，左起連續 3 個以上派彩，同一線只取金額最高的一組。
- WILD 代替一般符號，不代替 SCATTER／MONEY；整線 5 個 WILD 以星球 5 連計；同線同時可判時取金額高者。WILD 權重 3。
- SCATTER 3／4／5 個：總下注 ×2／×10／×50，免費遊戲 8／12／15 次；免費遊戲中可再觸發累加。
- 免費遊戲不扣款，下注沿用觸發當局。
- 免費局倍率**只套用到連線與 Scatter 派彩**，不套用到收集金額；`collectedMoney` 即實際派彩，`totalWin = lineWins 合計 + scatterWin + collectedMoney`。
- MONEY 權重 3；金額 = 總下注 × 倍數，倍數依權重抽：0.2（35%）／0.5（30%）／1（25%）／2（8%）／4（2%）。
  - 基本局：盤面有至少 1 個 WILD 才收集全部 MONEY，多個 WILD 不重複。
  - 免費局：自動收集；每收集 1 個進度 +1，滿 6 倍率 +1（上限 ×10）且下一局才套用；免費結束重置。
- 下注檔位 10／20／50／100／200／500（預設 50），初始餘額 10000；餘額不足回傳錯誤碼 `INSUFFICIENT_BALANCE`，加點走假後端 `addCredits()`。
- Debug 強制情境（需 `debugMode: true`）：`trigger-free`（觸發免費遊戲）、`big-win`（大獎，中排星球 4 連）、`wild-collect`（WILD 收集）、`retrigger`（再觸發，僅免費遊戲中可用）。

## 測試與模擬

**需要 Node.js 24（原生 TypeScript 執行）**（或支援原生 TypeScript type stripping 的 Node 版本）；**不需要安裝任何 devDependencies**。

```bash
npm test                        # 34 個測試：連線、Scatter、收集、倍率進度、錢包、固定種子、debug 情境、延遲
npm run simulate                # 種子 20261223：10 萬局基本局模擬（含免費局）
npm run simulate -- 20261224    # 指定種子
```

### 模擬結果（v1.1 最終數值，每局下注 50、各 10 萬局基本局；免費派彩計入分子、分母只計基本局下注）

| 指標 | 目標 | 種子 20261223 | 種子 20261224 |
|---|---|---|---|
| 總 RTP | 88–102% | 98.30% | 97.66% |
| 基本局 RTP | 55–75% | 69.02% | 69.64% |
| 免費局 RTP | — | 29.28% | 28.02% |
| 免費觸發率（每基本局） | 1.8–2.8% | 2.37% | 2.41% |
| 任意中獎率（基本局） | 30–45% | 43.16% | 42.80% |
| 連線命中率（基本局） | — | 27.01% | 26.80% |
| MONEY 收集率（基本局） | — | 21.93% | 21.73% |
| 平均每次免費遊戲局數 | — | 10.91 | 10.67 |
| 平均每次免費遊戲總贏 | 6–14 倍總下注 | 12.33 倍 | 11.64 倍 |
| 最高套用倍率 | 上限 ×10 | ×8 | ×9 |

平均每次免費遊戲總贏 = 每一輪免費遊戲（基本局觸發到 `justEnded` 的所有免費局，含再觸發）的派彩總和 ÷ 總下注，再對所有輪次取平均。

## 目前進度

- 步驟 0：Cocos Creator 3.8.8 專案環境確認、`.gitignore`、規格文件
- 步驟 1：骨架與純邏輯
- 步驟 1.5：數值調整（v1.1 最終數值，模擬達標，無畫面）
- 步驟 2 起：靜態畫面、轉輪演出、免費遊戲流程、音效與 debug 面板、Web 建置與 README 完整化
