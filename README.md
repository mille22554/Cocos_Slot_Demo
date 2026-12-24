# 星礦工坊 Star Ore Workshop — 5×3 老虎機 Demo

Cocos Creator 3.8.8 + TypeScript 的 5 欄 × 3 列老虎機 Demo（太空採礦主題）。

核心架構：**假後端決定結果，前端只播演出。**
前端只送出下注意圖，盤面、派彩、免費遊戲、錢包餘額全部由 `assets/scripts/server/` 的假後端產生並回傳；前端不自行計算中獎、不自行加減餘額。

## 目錄結構

```
assets/
  scripts/
    common/    共用：設定檔（slot53Config.ts）、配色（theme.ts）、純工具（uiKit.ts）、狀態機基底、事件
    server/    假後端：RNG、盤面生成、判定、錢包、免費遊戲狀態（禁止 import cc，不依賴 slot53/）
    slot53/    本款前端：Slot53App、ReelView、SymbolView、SymbolLibrary、TopBar、ControlBar、HelpOverlay、FreeGamePanel
  prefabs/slot53/  prefab：Symbol、TopBar、ControlBar、FreeGamePanel、HelpOverlay
  scenes/     主場景 Slot53.scene
  textures/slot53/ PNG 素材（symbols/、ui/）、Auto Atlas `.pac` 與 ATTRIBUTION.md
  fonts/      Noto Sans TC Regular / Bold 子集 TTF（OFL 1.1）
tools/        素材產生（generate-assets.mjs）、字型子集（build-fonts.mjs）、Auto Atlas（build-atlas.mjs）、
              序列化檔產生（build-slot53-assets.mjs）、參照驗證（verify-refs.mjs）
tests/        純邏輯與假後端測試（Node 執行，不依賴 Cocos）
docs/         規格（SPEC-slot53.md）、節點規格依據（EDITOR-ASSEMBLY.md）與字型授權（licenses/）
```

### 視覺與 prefab／scene（Cocos Creator 3.8.8）

視覺採全 prefab + PNG，腳本以 `@property` 參照節點／元件，靜態 UI 不在程式生成（ReelView 動態實例化 Symbol prefab、HelpOverlay 內容列動態生成除外）。
5 個 prefab、主場景 `assets/scenes/Slot53.scene` 與全部 `.meta` 已依 `docs/EDITOR-ASSEMBLY.md` 規格產生（沿用既有 `.meta` UUID，PNG `.meta` 含 sprite-frame 與 9-slice border）。

- 文字：全部 Label scale 0.5、fontSize／lineHeight／UITransform 加倍（視覺不變）、`cacheMode = CHAR`、Noto Sans TC Regular／Bold 子集 TTF（OFL 1.1，粗體用 Bold 字型檔不用 `isBold`）。字級統一為邏輯 13／15／16／20／24／30、文字色票統一為 6 色，以減少 CHAR 字元快取組合；CHAR 字元圖集容量調查與調整見 `docs/notes/CHAR-ATLAS-CAPACITY.md`。
- 排序：全部 Sprite／Label 掛 `cc.Sorting2D`（default layer + sortingOrder 分層：背景 0、面板 100–131、符號 200／期待框 270、文字 300、彈窗 400–425）。
- 圖集：`symbols/slot53-symbols.pac` 與 `ui/slot53-ui.pac`（Auto Atlas，max 1024×1024、padding 2、MaxRects、不旋轉）；`bg_stars.png` 設 `packable=false` 獨立。Cocos Auto Atlas 於建置時才合圖，編輯器預覽仍用碎圖。
- 素材重新產生：`node tools/generate-assets.mjs`（全部由程式自製，來源與授權見 `assets/textures/ATTRIBUTION.md`）。
- 字型子集：`node tools/build-fonts.mjs`；圖集設定：`node tools/build-atlas.mjs`；序列化檔重新產生：`node tools/build-slot53-assets.mjs`。
- 參照驗證：`node tools/verify-refs.mjs`（UUID／`__id__`、@property 指派、節點階層、Label scale/字級/CHAR/字型/不超框、Sorting2D 覆蓋與順序、Auto Atlas 覆蓋、9-slice border）。
- 在 Cocos Creator 3.8.8 開啟 `assets/scenes/Slot53.scene` 點 Preview／Play 即可看到靜態畫面。
- 免費遊戲面板與說明彈窗預設隱藏；可暫時於節點樹開啟 `FreeGamePanel` 的 active 檢視靜態樣式，或之後由 `Slot53App.setFreeGameInfo(...)` 顯示。

### 引擎修改

- Stock Cocos Creator 3.8.8 引擎的 Label CHAR 模式字元圖集固定為 `LetterAtlas(1024, 1024)`（`cocos/2d/assembler/label/letter-font.ts`），且不受 `dynamicAtlasManager` 或專案設定控制。本專案文字清晰化（fontSize ×2、scale 0.5）在高 `view.getScaleX()` 預覽下會填滿圖集，出現 warning 12100 `The font size is too big to be fitted into texture atlas` 與 `Can't find letter definition`。
- **本專案使用自訂引擎**（`<cocos-install>`），只把 `cocos/2d/assembler/label/letter-font.ts` 的 `_atlasWidth`／`_atlasHeight` 由 1024 改為 2048，其餘引擎邏輯不動。
- 未改引擎（或未重編自訂引擎）時的症狀：高 viewScale 預覽下，渲染順序最後的 **控制列按鈕文字消失**（開始／自動／加速／音效／說明／下注／＋／－／數字），Console 出現 12100 警告；開啟說明彈窗時動態文字也會缺字。
- 修改引擎 TypeScript 後，在 Cocos Creator 選單 **開發者 → 編譯引擎** 重編（或於引擎目錄執行 `npm run build:dev`），再重新 Preview。詳細調查與估算見 `docs/notes/CHAR-ATLAS-CAPACITY.md`。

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
- 步驟 2（已由步驟 2.5 取代）：原本的程式生成靜態 UI 方向作廢
- 步驟 2.5：PNG 素材、腳本改 prefab 友善（@property）、prefab／scene／.meta 序列化檔由 `tools/build-slot53-assets.mjs` 產生並通過 `tools/verify-refs.mjs`
- 步驟 2.6：修跑版、文字清晰化（scale 0.5、CHAR）、Noto Sans TC 子集字型、Sorting2D 分層、Auto Atlas，改產生腳本並擴充 `verify-refs`；待預覽確認畫面／Console／Stats DC
- 步驟 3：符號無文字化、串假後端（Promise＋150–400ms 延遲）、轉輪滾動／依序停輪／回彈、Scatter 期待演出、中獎線輪播、星幣收集飛行、BIG/MEGA WIN、免費遊戲自動連續轉動／再觸發／倍率升級／結算、加速、快速停輪、餘額不足提示；改產生腳本重新產生 prefab/scene 並擴充 `verify-refs`
- 步驟 3.1：符號圖示重新產生（透明底無框、無名牌／無文字、圖形置中填滿；MONEY 金額文字描邊）；輪帶停輪位置映射抽成 `common/reelStrip.ts` 並加測試（停輪後不再替換可見符號）；高亮框移到 Mask 外 `Effects` 特效層（期待框、星幣飛行同層處理）
- 步驟 3.2：修正符號圖示拉伸（SpriteFrame trim 後非正方形 rect 被 Icon 150×150 拉伸）；11 張符號 meta 關閉 trim（`trimType=none`、完整 raw 256×256）、Icon `_isTrimmedMode=false`；verify-refs 檢查 trim 設定與所有符號 Sprite 顯示長寬比
- 步驟 3.3–3.5：依 sample 對齊流程（停輪同步、期待判定、起轉保留盤面）、三段加速（一般／快／急速，參數集中 `common/speedTiers.ts`、每轉鎖定）、中獎改無框呈現（中獎符號原亮度＋脈動、其餘壓暗；期待框內縮不重疊）
- 步驟 3.6–3.8：符號圖示辨識度重做（11 種獨立輪廓：金磚堆／切角銀錠／銅礦石塊等，不靠顏色區分；透明底無框、trim 關閉、正確長寬比），說明賠付表每列加同一批 SpriteFrame 符號小圖示
- 步驟 3.10：UI 換皮（扁平單色風：`#10162E` 底／`#182040` 面板／`#33406E` 2px 邊框／圓角 16／`#DEB969` 金）；`generate-assets.mjs` 重產 UI PNG、不覆寫外部 game-icons 符號；WILD／SCATTER 盤面文字標籤、MONEY 金額不加重疊底襯、說明頁特殊符號圖示與欄寬修正
- 步驟 4：自動模式（自動／停止自動切換、每局結束依速度檔位間隔自動下一局、免費遊戲期間持續、手動停止／餘額不足／開說明頁停止、自動期間鎖定下注）＋下注區 －／下注框／＋ 12px 對稱間距；急停改短時收輪動畫（一般速度逐欄錯開＋小回彈，快／急速同時收）
- 步驟 5 起：音效、debug 面板、Web 建置與 README 完整化

### 操作與測試

- 點「開始」或按空白鍵：開始轉動；轉動中再按可快速停輪；演出中可跳過輪播／BIG WIN／免費提示與結算。
- 加速三段：一般／快／急速（轉動中可切換，下一轉生效；免費遊戲逐局鎖定）；快／急速為五欄同時起停、縮短各演出與等待（不自動跳過），參數集中於 `common/speedTiers.ts`；狀態存 `localStorage`。
- 測試用 URL 參數（不影響一般遊玩）：`?scenario=trigger-free`、`?scenario=big-win`、`?scenario=wild-collect`、`?scenario=retrigger`（可逗號串接，依序套用，例如 `?scenario=trigger-free,retrigger`）；`?seed=123` 固定種子；`?balance=10` 指定初始餘額（測試餘額不足）。
- Debug 面板：`?debug=1`（或本機預覽）顯示右上角 DOM 浮層，可輸入固定種子、排入／移除強制情境佇列、加點（+100／+1,000／+10,000）、快速切換加速與自動模式；`?debug=0` 關閉。
