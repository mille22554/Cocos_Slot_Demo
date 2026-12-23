# 星礦工坊 Star Ore Workshop — 5×3 老虎機 Demo

Cocos Creator 3.8.8 + TypeScript 的 5 欄 × 3 列老虎機 Demo（太空採礦主題）。

核心架構：**假後端決定結果，前端只播演出。**
前端只送出下注意圖，盤面、派彩、免費遊戲、錢包餘額全部由 `assets/scripts/server/` 的假後端產生並回傳；前端不自行計算中獎、不自行加減餘額。

## 目錄結構

```
assets/scripts/
  common/    共用：狀態機基底、事件（純 TypeScript，不依賴 Cocos）
  server/    假後端：RNG、盤面生成、判定、錢包、免費遊戲狀態（禁止 import cc）
  slot53/    本款設定與前端演出（目前僅設定檔，畫面留待後續步驟）
tests/       純邏輯與假後端測試（Node 執行，不依賴 Cocos）
docs/        規格文件（實作以 docs/SPEC-slot53.md 為準）
```

### 設定檔（單一來源）

- `assets/scripts/slot53/config.ts`：符號、賠付、權重、10 條連線、Scatter 獎項、MONEY 倍數權重、下注檔位、初始餘額、大獎門檻等。
- 前端、假後端與測試共用同一份設定，不另外寫死第二份。

### 假後端模組

- `rng.ts`：mulberry32 可種子化 RNG（預設種子 `Date.now()`）
- `grid.ts`：盤面生成（每格依權重表獨立抽符號；MONEY 再抽金額倍數）
- `evaluator.ts`：連線判定、Scatter 判定、MONEY 收集判定（純函式）
- `freeGameState.ts`：免費遊戲剩餘次數／倍率／進度／累積派彩
- `wallet.ts`：餘額、扣款、派彩、加點
- `debugScenarios.ts`：debug 強制情境盤面生成
- `slot53Server.ts`：session 狀態持有者，提供 `spin()`／`addCredits()`／`getSnapshot()`；模擬延遲 150–400ms，Promise 回傳
- `types.ts`：`SpinRequest`／`SpinResult`／`LineWin` 等介面形狀

## 玩法規則摘要

- 5 欄 × 3 列、10 條連線，左起連續 3 個以上派彩，同一線只取金額最高的一組。
- WILD 代替一般符號，不代替 SCATTER／MONEY；整線 5 個 WILD 以星球 5 連計；同線同時可判時取金額高者。
- SCATTER 3／4／5 個：總下注 ×2／×10／×50，免費遊戲 10／15／20 次；免費遊戲中可再觸發累加。
- 免費遊戲不扣款，下注沿用觸發當局；倍率套用到該局全部派彩。
- MONEY 金額 = 總下注 × 倍數（0.5／1／2／3／5／10，依權重抽取）。
  - 基本局：盤面有至少 1 個 WILD 才收集全部 MONEY，多個 WILD 不重複。
  - 免費局：自動收集；每收集 1 個進度 +1，滿 4 倍率 +1（上限 ×10）且下一局才套用；免費結束重置。
- 下注檔位 10／20／50／100／200／500（預設 50），初始餘額 10000；餘額不足回傳錯誤碼 `INSUFFICIENT_BALANCE`，加點走假後端 `addCredits()`。
- Debug 強制情境（需 `debugMode: true`）：`trigger-free`（觸發免費遊戲）、`big-win`（大獎）、`wild-collect`（WILD 收集）、`retrigger`（再觸發，僅免費遊戲中可用）。

## 測試與模擬

需求：Node.js 24（或支援原生 TypeScript type stripping 的 Node 版本），**不需要安裝任何 devDependencies**。

```bash
npm test        # 34 個測試：連線、Scatter、收集、倍率進度、錢包、固定種子、debug 情境、延遲
npm run simulate # 10 萬局基本局模擬（含免費局），輸出命中率、免費觸發率、RTP
```

目前模擬結果（種子 20261223、每局下注 50、10 萬局基本局）：

| 指標 | 數值 |
|---|---|
| 連線命中率（基本局） | 22.31% |
| 任意中獎率（基本局） | 37.55% |
| MONEY 收集率（基本局） | 19.53% |
| 免費觸發率（每基本局） | 2.40%（約 41.7 局一次） |
| 平均每次觸發免費局數 | 14.13 |
| 基本局派彩 RTP | 87.48% |
| 免費局派彩 RTP | 161.28% |
| RTP 估計 | 248.76% |

> 目前數值為規格原始值，RTP 高於目標區間 80–110%，留待步驟 6 調整權重／賠付後重跑。

## 目前進度

- 步驟 0：Cocos Creator 3.8.8 專案環境確認、`.gitignore`、規格文件
- 步驟 1：骨架與純邏輯（本階段完成，無畫面）
- 步驟 2 起：靜態畫面、轉輪演出、免費遊戲流程、音效與 debug 面板、Web 建置與 README 完整化
