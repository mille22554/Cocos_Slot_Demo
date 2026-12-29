# 星礦工坊 Star Ore Workshop — 5×3 老虎機 Demo

> **線上試玩**：https://mille22554.github.io/Cocos_Slot_Demo/ （建議使用桌面瀏覽器）

Cocos Creator 3.8.8 + TypeScript 的 5 欄 × 3 列老虎機 Demo（太空採礦主題）。

> **模擬聲明**：本專案為個人作品展示用的純模擬（Mock）Demo。遊戲內餘額、下注、派彩與免費遊戲皆為虛擬數值；**沒有真錢、沒有儲值／提領、沒有金流，也沒有真實後端或任何網路請求**。不構成賭博服務。

核心架構：**假後端決定結果，前端只播演出。**
前端只送出下注意圖，盤面、派彩、免費遊戲、錢包餘額全部由 `assets/scripts/server/` 的假後端產生並回傳；前端不自行計算中獎、不自行加減餘額。

## 畫面

以下為 `web-desktop` Release 建置（`debug=false`）以 `?debug=0`（無 Stats／Debug 面板）在 1280×720 視窗擷取的遊戲畫面，僅保留遊戲可視區域：

### 主畫面（IDLE）

![主畫面：餘額、5×3 轉輪、下注資訊與控制列](docs/screenshots/main.png)

*主畫面（來源：`web-desktop` Release 建置、`?debug=0`、1280×720）。*

### Scatter 期待演出

![期待演出：已停兩顆 SCATTER，最後一欄亮起垂直能量通道與光軌](docs/screenshots/anticipation.png)

*Scatter 期待演出，最後一欄為強階聚焦（來源：同上）。*

### 免費遊戲觸發報獎

![免費遊戲報獎宣告卡：8 次免費旋轉、觸發派彩 +100](docs/screenshots/free-game-award.png)

*免費遊戲報獎宣告卡 `FreeGameIntro`（來源：同上；待機、無掃光時點）。*

### 免費遊戲結算

![免費遊戲結算卡：免費遊戲結束，本輪累積贏分 70](docs/screenshots/settlement.png)

*免費遊戲結算 `FreeGameEnd`（來源：同上）。*

其餘畫面（中獎線輪播、BIG WIN／MEGA WIN、免費遊戲進行中面板、說明與賠付表彈窗）以文字描述，不另附圖。

## 目錄結構

```
assets/
  scripts/
    common/    共用純邏輯與設定：slot53Config、theme、slot53Display、speedTiers、stateMachine、events、
               reelStrip、anticipation、freeGameIntro、freeGameEnd、slot53Audio、format、uiKit
    server/    假後端：rng、grid、evaluator、freeGameState、wallet、debugScenarios、slot53Server、errors、types
               （禁止 import cc，不依賴 slot53/）
    slot53/    前端：Slot53App、ReelView、SymbolView、SymbolLibrary、TopBar、ControlBar、HelpOverlay、
               FreeGamePanel、FreeGameIntro、FreeGameEnd、Slot53Audio、DebugPanel
  prefabs/slot53/  5 個 prefab：Symbol、TopBar、ControlBar、FreeGamePanel、HelpOverlay
  scenes/     主場景 Slot53.scene
  textures/    ATTRIBUTION.md、slot53/（slot53-all.pac 單一 Auto Atlas、symbols/ 11 張符號 PNG、ui/ 37 張 UI PNG）
  fonts/      Noto Sans TC Regular / Bold 子集 TTF（OFL 1.1）
tools/        素材產生（generate-assets.mjs）、字型子集（build-fonts.mjs）、Auto Atlas 設定（build-atlas.mjs）、
              序列化檔產生（build-slot53-assets.mjs）、參照驗證（verify-refs.mjs）、
              符號 manifest（symbol-icons-manifest.json）、字集（font-charset.txt）
tests/        純邏輯、假後端與演出時序測試（Node 執行，不依賴 Cocos）
docs/         規格（SPEC-slot53.md）、節點規格依據（EDITOR-ASSEMBLY.md）、
              CHAR 字元圖集調查（notes/CHAR-ATLAS-CAPACITY.md）、字型授權（licenses/）、
              screenshots/（4 張 README 截圖）
build-templates/
  web-desktop/ 全版頁面範本（index.html、style.css；建置時覆寫輸出）
```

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
- Debug 強制情境（需 `debugMode: true`；僅嚴格本機或編輯器預覽生效，公開部署版執行期忽略）：`trigger-free`（觸發免費遊戲）、`big-win`（大獎，中排星球 4 連）、`wild-collect`（WILD 收集）、`retrigger`（再觸發，僅免費遊戲中可用）。`?seed=123`（固定種子）與 `?balance=10`（指定初始餘額）為公開可用參數。

## 視覺與 prefab／scene（Cocos Creator 3.8.8）

視覺採全 prefab + PNG，腳本以 `@property` 參照節點／元件，靜態 UI 不在程式生成（ReelView 動態實例化 Symbol prefab、HelpOverlay 內容列動態生成除外）。
5 個 prefab、主場景 `assets/scenes/Slot53.scene` 與全部 `.meta` 已依 `docs/EDITOR-ASSEMBLY.md` 規格產生（沿用既有 `.meta` UUID，PNG `.meta` 含 sprite-frame 與 9-slice border）。

- 文字：全部 Label scale 0.5、fontSize／lineHeight／UITransform 加倍（視覺不變）、`cacheMode = CHAR`、Noto Sans TC Regular／Bold 子集 TTF（OFL 1.1，粗體用 Bold 字型檔不用 `isBold`）。字級統一為邏輯 13／15／16／20／24／30、文字色票統一為 6 色，以減少 CHAR 字元快取組合；CHAR 字元圖集容量調查與調整見 `docs/notes/CHAR-ATLAS-CAPACITY.md`。
- 排序：全部 Sprite／Label 掛 `cc.Sorting2D`（default layer + sortingOrder 分層：背景 0、面板 100–131、符號 200／期待框 270、文字 300、彈窗 400–425）。
- 圖集：`assets/textures/slot53/slot53-all.pac`（單一 Auto Atlas，遞迴收納 `symbols/` 與 `ui/`；max 2048×2048、padding 2、MaxRects、不旋轉）；`bg_stars.png`、`fg_vignette.png` 設 `packable=false` 獨立。Cocos Auto Atlas 於建置時才合圖，編輯器預覽仍用碎圖。
- 素材重新產生：`node tools/generate-assets.mjs`（UI PNG 由程式自製，不覆寫 `symbols/`；來源與授權見 `assets/textures/ATTRIBUTION.md`）。
- 字型子集：`node tools/build-fonts.mjs`；圖集設定：`node tools/build-atlas.mjs`；序列化檔重新產生：`node tools/build-slot53-assets.mjs`。
- 參照驗證：`node tools/verify-refs.mjs`（UUID／`__id__`、@property 指派、節點階層、Label scale/字級/CHAR/字型/不超框、Sorting2D 覆蓋與順序、Auto Atlas 覆蓋、9-slice border）。
- 在 Cocos Creator 3.8.8 開啟 `assets/scenes/Slot53.scene` 點 Preview／Play 即可看到畫面。
- 免費遊戲面板與說明彈窗預設隱藏；可暫時於節點樹開啟 `FreeGamePanel` 的 active 檢視靜態樣式，或由 `Slot53App.setFreeGameInfo(...)` 顯示。

### 引擎修改（CHAR 2048，引擎原始碼不在 repo，需手動套用）

- Stock Cocos Creator 3.8.8 引擎的 Label CHAR 模式字元圖集固定為 `LetterAtlas(1024, 1024)`（`cocos/2d/assembler/label/letter-font.ts`），且不受 `dynamicAtlasManager` 或專案設定控制。本專案文字清晰化（fontSize ×2、scale 0.5）在高 `view.getScaleX()` 預覽下會填滿圖集，出現 warning 12100 `The font size is too big to be fitted into texture atlas` 與 `Can't find letter definition`。
- **本專案需要自訂引擎**：`cocos/2d/assembler/label/letter-font.ts` 開頭兩個模組常數 `_atlasWidth`／`_atlasHeight` 由 1024 改為 2048（只改這兩行，其餘引擎邏輯不動）：

  ```diff
  -const _atlasWidth = 1024;
  -const _atlasHeight = 1024;
  +const _atlasWidth = 2048;
  +const _atlasHeight = 2048;
  ```

- 引擎原始碼**不在本 repo**，clone 後需自行準備一份 Cocos Creator 3.8.8 引擎原始碼並手動套用上述修改：
  1. 在 Cocos Creator 偏好設定 → 引擎管理器 → Cocos Engine 選 **Use Custom**，指向已套用修改的自訂引擎目錄（剛改路徑需重啟編輯器）。
  2. 編譯引擎：編輯器選單 **開發者 → 編譯引擎**（或在引擎目錄執行 `npm run build:dev`／`npm run build`）。
  3. 重新開啟 `assets/scenes/Slot53.scene` Preview；重新執行 Web 建置時會以自訂引擎產出。
- 未套用（或未重編）自訂引擎時的症狀：高 viewScale 預覽下，渲染順序最後的**控制列按鈕文字消失**（開始／自動／加速／音效／說明／下注／＋／－／數字），Console 出現 12100 警告；開啟說明彈窗時動態文字也會缺字。
- 最終實測（預覽與建置皆用已套用 2048 的自訂引擎）：遊玩期間（IDLE、轉動、期待、中獎演出、免費遊戲報獎宣告卡、結算卡、說明彈窗）Console 未出現 12100 或 `Can't find letter definition`。
- 詳細調查、估算與驗收步驟見 `docs/notes/CHAR-ATLAS-CAPACITY.md`。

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
- `errors.ts`：`Slot53Error` 類別與 `Slot53ErrorCode` 型別（`INSUFFICIENT_BALANCE`、`INVALID_BET`、`INVALID_AMOUNT`、`INVALID_DEBUG_SCENARIO`），統一假後端錯誤碼
- `types.ts`：`SpinRequest`／`SpinResult`／`LineWin` 等介面形狀

## 操作與測試

- 點「開始」或按空白鍵：開始轉動；轉動中再按可急停；演出中可跳過輪播／BIG WIN／免費提示與結算。
- 加速三段：一般／快／急速（每轉開始鎖定，下一轉生效；免費遊戲逐局鎖定），參數集中於 `common/speedTiers.ts`；狀態存 `localStorage`（`slot53.speed`）。
- 自動模式：ControlBar「自動／停止自動」切換，每局結束依速度檔位間隔自動下一局；免費遊戲期間持續、可隨時停止、開說明頁會先停自動；自動期間鎖定下注。
- 音效：程序化 WebAudio 合成（oscillator＋gain envelope，無音檔），首次互動後才建立 `AudioContext`；「音效」按鈕切換開關，狀態存 `localStorage`（`slot53.sound`）。
- URL 參數（不影響一般遊玩）：`?seed=123` 固定種子、`?balance=10` 指定初始餘額（測試餘額不足）為公開可用參數。`?scenario=trigger-free`、`?scenario=big-win`、`?scenario=wild-collect`、`?scenario=retrigger`（可逗號串接，依序套用，例如 `?scenario=trigger-free,retrigger`）僅在嚴格本機（`localhost`／`127.0.0.1`／`::1`／`[::1]`，大小寫無關）或編輯器預覽生效；公開部署版執行期忽略（不開 debugMode、不入佇列、不顯示浮層）。
- Debug 浮層：本機／編輯器預覽下 `?debug=1`、`?debug=true` 或 `?debug`（空值）顯示右側 DOM 浮層，`?debug=0`／`false` 隱藏，未指定時預設顯示；非本機（含 `localhost.example.com` 類主機名稱、空 hostname）一律忽略。浮層可輸入固定種子、排入／移除強制情境佇列、加點（+100／+1,000／+10,000）、快速切換加速與自動模式。

## 環境版本與指令

實測環境：

| 項目 | 版本 |
|---|---|
| Node.js | 24.16.0（原生執行 TypeScript，不需編譯） |
| npm | 11.13.0 |
| TypeScript | 5.6.3（devDependencies，僅 `npm run typecheck` 使用） |
| Cocos Creator | 3.8.8（Web 建置平台 `web-desktop`） |
| Python | 3.x＋fonttools（僅重產字型子集時需要，可選） |

需要 Node.js 24（原生 TypeScript 執行）；一般測試與模擬**不需要安裝任何 devDependencies**，只有 `npm run typecheck` 需要 `npm install` 取得 TypeScript。

```bash
npm test                        # 95 個測試（純邏輯、假後端、演出時序、音效）
npm run typecheck               # tsc --noEmit（型別與識別字檢查）
npm run simulate                # 種子 20261223：10 萬局基本局模擬（含免費局）
npm run simulate -- 20261224    # 指定種子
node tools/verify-refs.mjs      # scene/prefab/資源參照與規格檢查（需 PASS）
```

素材與序列化檔重新產生（非必要）：

```bash
node tools/generate-assets.mjs       # 重產 UI PNG（不覆寫 symbols/）
node tools/build-fonts.mjs           # 重產 Noto Sans TC 子集字型（需 python + fonttools）
node tools/build-atlas.mjs           # 重產 .pac 與相關設定
node tools/build-slot53-assets.mjs   # 重產 5 個 prefab、Slot53.scene 與 .meta
```

Web 建置（Cocos Creator 3.8.8 CLI；產物輸出到 `build/web-desktop`，`build/` 已列入 `.gitignore`）：

```bash
<CocosCreator.exe> --project <本專案目錄> --build "platform=web-desktop;debug=false;md5Cache=false"
```

- `debug=false` 為 Release 建置（正式部署產物），`debug=true` 為 Debug 建置（僅供量測 Stats／DC，不進版控）。
- 若編輯器同時開著同一專案，CLI 可能因日誌檔被佔用回傳非 0，但建置日誌顯示 Finished 且產物完整（實測曾遇此情況）。

## 實測紀錄

### 模擬複驗（2 種子 × 10 萬局基本局）

未改任何數值；直接重跑 `tests/simulate.ts`（每局下注 50，基本局各 100,000 局，含免費局；無 dump 檔產出）。

| 指標 | 目標 | 種子 20261223 | 種子 20261224 |
|---|---|---|---|
| 基本局數 | — | 100,000 | 100,000 |
| 總局數（含免費局） | — | 125,893 | 125,698 |
| 免費局數 | — | 25,893 | 25,698 |
| 基本局總下注 | — | 5,000,000 | 5,000,000 |
| 總派彩 | — | 4,915,215 | 4,883,030 |
| 免費觸發次數（約每 N 基本局一次） | — | 2,374（約 42.1 局一次） | 2,408（約 41.5 局一次） |
| 再觸發次數 | — | 668 | 588 |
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

口徑說明：

- 總 RTP／基本局 RTP／免費局 RTP 分母皆為基本局總下注（5,000,000）；免費局派彩計入總 RTP 分子，基本局派彩計入基本局 RTP，免費局派彩 ÷ 基本局總下注 = 免費局 RTP。
- 任意中獎率 = 基本局 `totalWin > 0`（含連線、Scatter、MONEY 收集）的比例；連線命中率 = 基本局至少有一條連線派彩（`lineWins` 非空）的比例；MONEY 收集率 = 基本局實際收集到 MONEY（盤面有 WILD 且含 MONEY）的比例。
- 平均每次免費遊戲總贏 = 每一輪免費遊戲（基本局觸發到 `justEnded` 的所有免費局，含再觸發）的派彩總和 ÷ 總下注，再對所有輪次取平均。
- 「—」表無訂定目標，只列實測；兩項種子結果與既有規格一致，且全部落在既有目標區間內，無偏離。

### Web 建置（Release）與 Auto Atlas

- 平台 `web-desktop`、Cocos Creator 3.8.8、`debug=false`、`md5Cache=false`。
- 全版頁面範本：`build-templates/web-desktop/index.html`（1,508 bytes）與 `style.css`（1,400 bytes）在建置時覆寫輸出；背景 `#10162E`、無標題列／白邊／捲軸，畫布 16:9 等比置中（letterbox 同底色，不拉伸）。
- 產物總量：**131 個檔案、8,455,903 bytes（約 8.06 MiB）**。
- 依副檔名拆解：

| 類型 | 檔數 | bytes |
|---|---|---|
| `.js` | 16 | 4,780,322 |
| `.json` | 58 | 1,154,732 |
| `.png` | 48 | 1,105,828 |
| `.ttf` | 2 | 710,580 |
| `.wasm` | 2 | 674,630 |
| `.bin` | 2 | 25,753 |
| `.html` | 1 | 1,508 |
| `.ico` | 1 | 1,150 |
| `.css` | 1 | 1,400 |

- 最大檔案：`cocos-js/_virtual_cc-*.js` 3,137,323 bytes、`assets/internal/import/07/07d3aae9f.json` 1,077,339、`cocos-js/bullet.release.asm-*.js` 940,787、單一圖集頁 `assets/main/native/18/1854cc823.png` 548,378（698×1938）、`cocos-js/assets/bullet.release.wasm` 469,455、`cocos-js/spine.asm-*.js` 362,717、`NotoSansTC-Bold.ttf` 355,468、`NotoSansTC-Regular.ttf` 355,112。
- Auto Atlas 實際產出 **1 頁**（`698×1938`，45 個 frame：11 符號＋34 UI；頁內大圖：`fg_star_disc` 360×360、`fx_warm_flash`／`fx_curtain` 160×512、`fg_sweep` 64×320）：
  - 參數：`maxWidth`／`maxHeight` 2048、`padding` 2、`allowRotation` false、`forceSquared` false、`MaxRects`、`filterUnused` true、`removeTextureInBundle`／`removeImageInBundle`／`removeSpriteAtlasInBundle` true。
  - `bg_stars.png`、`fg_vignette.png` 為 `packable=false` 獨立大圖（節點直接參照、各佔 1 次繪製）；未使用的 `highlight_frame.png` 不進建置。
  - 被合圖的 45 張原圖（501 KB）仍留在 bundle：Cocos Creator 3.8.8 對 prefab／scene 靜態引用碎圖採保守全量匯出（`use_image_in_atlas` 警告），即使勾選剔除選項也不移除；但執行期只載入 3 張 PNG（`bg_stars`、`fg_vignette`、單一圖集頁），原始碎圖不會被讀取。
- CHAR 未爆頁：Release、Debug 建置與預覽全程（含期待、報獎宣告卡、結算卡、說明彈窗）Console 未出現 warning 12100 或 `Can't find letter definition`；Release 首次載入 0 錯誤 0 警告。
- 除錯入口管制（Release 執行期）：`?scenario=` 與 Debug 浮層（含 `?debug=true`）僅在嚴格本機（`localhost`／`127.0.0.1`／`::1`／`[::1]`，大小寫無關）或編輯器預覽生效；公開部署版（如 GitHub Pages）執行期忽略（不開 debugMode、不入佇列、不顯示浮層）。`?seed=` 與 `?balance=` 維持公開可用。

### DC（Draw Call）實測

量測方式：Playwright 開啟 `?debug=0&seed=1`（既有 `?seed` 測試參數固定同一局序列；`?debug=0` 保持 debug 面板關閉），`cc.profiler.hideStats()` 關閉 Stats 疊層後逐幀讀取 `cc.director.root.device._numDrawCalls`；瀏覽器視窗 1280×720（可視 1280×720），以自動模式＋急速遊玩取樣。期待取「SPINNING、`ant=focus`、`focusCol=4`、`strong=true`」（同一欄位、同一盤面）；報獎取 `FreeGameIntro` phase `idle` 且 `sweepNode.active=false`（無掃光時點）。

- **預覽**：編輯器 Preview（`localhost:7456`，畫布 1280×673）。
- **建置**：Release 版沒有 Stats／profiler 疊層，故以 `debug=true` 建置（與 Release 同專案同設定、只差 debug 旗標）量測；另於 Release 版（`debug=false`）以 `device._numDrawCalls` 直接讀值，結果與 Debug 相同（差異 0）。

| 狀態 | 預覽 | 建置（調整前，3 頁圖集） | 建置（調整後，單頁圖集） |
|---|---|---|---|
| IDLE（穩定 60 幀） | 10 | 18 | 10 |
| 期待中（`ant=focus`、`focusCol=4`、`strong`） | 12 | 22（20–22） | 12 |
| 報獎宣告卡 `FreeGameIntro`（idle、無掃光） | 17 | 20 | 17 |
| 說明彈窗 `HelpOverlay` 開啟 | 26 | 37 | 26 |
| 全段最大 | 17 | 32 | 17 |

備註：

- 調整前為 symbols 2 頁＋UI 1 頁（max 1024）；調整後為單一 `slot53-all.pac`（max 2048）1 頁，跨頁切批消失，四項狀態（IDLE／期待／報獎／說明）皆與預覽一致。
- 同一固定樣本下數值穩定（例如調整後 IDLE 60/60 幀皆 10、期待 60–132 幀皆 12、報獎 74–216 幀皆 17）；Release 與 Debug 量測差異為 0。
- 僅用實際可達狀態與 `?seed` 測試參數（`?seed` 為公開可用參數），未改動遊戲邏輯或新增 debug 開關；低機率狀態（BIG WIN／MEGA WIN、再觸發、單欄落空等）未量測。
- 口徑註記：「全段最大」取完整遊戲流程逐幀取樣的最大值，不含手動開啟的說明彈窗（說明彈窗另列為獨立 UI 狀態）；原始逐幀量測紀錄未保存在 repo，本表沿用既有量測整理。

## 測試與驗證

- `npm test`：**95 個測試全數通過**（9 個測試檔：`paytable`、`server`、`reelStrip`、`speedTiers`、`anticipation`、`freeGameIntro`、`freeGameEnd`、`displayTiming`、`audio`）。
- `npm run typecheck`：通過。
- `node tools/verify-refs.mjs`：**PASS**（9,723 項檢查）。

## 授權與素材（與 `assets/textures/ATTRIBUTION.md` 逐項一致）

- **符號圖示**（`assets/textures/slot53/symbols/`，11 張 256×256 透明底 PNG）：來源 **game-icons.net**，作者 **Lorc／Delapouite／Willdabeast**，授權 **CC BY 3.0**（https://creativecommons.org/licenses/by/3.0/）。使用方式：以素材包原檔（本機來源檔，未進版控，僅含 11 張 PNG，與 repo 內檔案雜湊一致）替換，**本專案未修改像素**；素材包未附個別圖示作者對應、頁面網址與版本號，逐檔對照見 `assets/textures/ATTRIBUTION.md`（不推測補填）。`tools/generate-assets.mjs` 不產生也不覆寫 `symbols/`。
- **UI 圖檔**（`assets/textures/slot53/ui/`，37 張 PNG）：**本專案原創**，由 `tools/generate-assets.mjs` 程式自製，可重跑產生。
- **字型**（`assets/fonts/`）：**Noto Sans TC** Regular（355,112 bytes）／Bold（355,468 bytes），由 Google Fonts `ofl/notosanstc/NotoSansTC[wght].ttf` 以 fontTools 實例化 `wght=400／700` 後依 `tools/font-charset.txt`（1,022 字元）子集化；授權 **SIL Open Font License 1.1（OFL）**，全文見 `docs/licenses/OFL-NotoSansTC.txt`；詳細來源與重產方式見 `assets/textures/ATTRIBUTION.md`。
- **音效**：**本專案自製程序化合成**（WebAudio oscillator＋gain envelope），**repo 內無任何音檔**，無第三方音效素材。
- 逐檔清單與尺寸見 `assets/textures/ATTRIBUTION.md`。

## 開發紀錄

- 步驟 0：Cocos Creator 3.8.8 專案環境確認、`.gitignore`、規格文件
- 步驟 1：骨架與純邏輯
- 步驟 1.5：數值調整（v1.1 最終數值，模擬達標，無畫面）
- 步驟 2（已由步驟 2.5 取代）：原本的程式生成靜態 UI 方向作廢
- 步驟 2.5：PNG 素材、腳本改 prefab 友善（@property）、prefab／scene／.meta 序列化檔由 `tools/build-slot53-assets.mjs` 產生並通過 `tools/verify-refs.mjs`
- 步驟 2.6：修跑版、文字清晰化（scale 0.5、CHAR）、Noto Sans TC 子集字型、Sorting2D 分層、Auto Atlas，改產生腳本並擴充 `verify-refs`
- 步驟 3：符號無文字化、串假後端（Promise＋150–400ms 延遲）、轉輪滾動／依序停輪／回彈、Scatter 期待演出、中獎線輪播、星幣收集飛行、BIG/MEGA WIN、免費遊戲自動連續轉動／再觸發／倍率升級／結算、加速、快速停輪、餘額不足提示
- 步驟 3.1–3.10：符號圖示重做與拉伸修正、對齊既有參考機台流程（停輪同步、期待判定、起轉保留盤面）、三段加速、中獎無框脈動壓暗、UI 扁平單色換皮與說明頁修正
- 步驟 4：自動模式（自動／停止自動切換、每局結束依速度檔位間隔自動下一局、免費遊戲期間持續、手動停止／餘額不足／開說明頁停止、自動期間鎖定下注）＋下注區 －／下注框／＋ 對稱間距；急停短時收輪
- 步驟 5：程序化音效（WebAudio 合成、無音檔、靜音開關存 `localStorage`）與 `tests/audio.test.ts`；免費遊戲報獎宣告卡（`FreeGameIntro`）／結束結算卡（`FreeGameEnd`）與測試；期待光效改 PNG Sprite；排序與 Mask 合併效能優化；UI 更新時機防劇透
- 步驟 6：模擬複驗（2 種子 × 10 萬局）、Web 建置（Release 參考產物＋Debug 量 DC）、Auto Atlas 頁數與 CHAR 驗證、DC 量測、README 完整化、發布前邊界檢查
- 步驟 7：建置版 DC 診斷與 Auto Atlas 調整（單一 `slot53-all.pac` 2048×2048、1 頁；DC 與預覽一致；README 數字更新）
- 步驟 8：金額顯示整數化與 count-up 整數跳動、除錯入口限制（僅本機／編輯器預覽）、全版頁面範本與 GitHub Pages 線上部署、README 定稿
