# 5×3 老虎機 Demo — 實作規格 v1.2

日期：2026-12-23（v1.1 數值調整；v1.2 視覺改為全 prefab + PNG）
狀態：步驟 0、1、1.5、2.5、2.6、3、3.1、3.2、3.3、3.4、3.5、3.6、3.7、3.8、3.10、4 完成，待使用者開啟 `assets/scenes/Slot53.scene` 預覽實測。步驟 2.5 的素材、腳本、prefab／scene／.meta 序列化檔均由 opencode 產生（產生腳本見 `tools/`）並通過 `tools/verify-refs.mjs` 參照驗證。
分工：**opencode 產生 prefab／scene／.meta 序列化檔；使用者只負責預覽驗證**，不需手動組裝（`docs/EDITOR-ASSEMBLY.md` 保留作為節點與數值規格依據）。

## 預設值（未另外指定就照這個）

- 遊戲名：《星礦工坊》Star Ore Workshop，主題太空採礦。
- 音效：WebAudio 程序化合成，不用音檔。
- Repo 名稱建議：`cocos-machine-demos`，第一款完成就公開。
- 引擎：Cocos Creator 3.8.8 + TypeScript，Web 版優先，設計解析度 1280×720 橫向。
- 視覺：全 prefab + PNG（正式專案做法）。PNG 素材由腳本程式生成、放 `assets/textures/slot53/`；靜態 UI 不程式生成；prefab／scene／.meta 序列化檔由 opencode 依 `docs/EDITOR-ASSEMBLY.md` 節點規格產生（`tools/build-slot53-assets.mjs`），使用者只預覽驗證。

## 邊界（不可違反）

- 程式全部新寫，美術全部程式生成或免費授權素材，主題、名稱、數值全部自訂。
- 不得出現任何公司代號、產品名、API 格式、欄位命名、賠付數值、內部用語。
- 不得複製或改寫任何既有專案的程式碼與素材；需要的功能照本規格重新實作。
- README 只描述本作品本身，不提任何公司經歷。

## 核心架構

一句話：**假後端決定結果，前端只播演出。**

### 模組切分

```
assets/
  scripts/
    common/    共用：設定檔（slot53Config.ts）、配色（theme.ts）、純工具（uiKit.ts）、狀態機基底、事件、音效合成、操作列 UI
    server/    假後端：RNG、盤面生成、判定、錢包、免費遊戲狀態（禁止 import cc）
    slot53/    本款前端：Slot53App、ReelView、SymbolView、SymbolLibrary、TopBar、ControlBar、HelpOverlay、FreeGamePanel、FreeGameIntro
  prefabs/slot53/  prefab：Symbol、TopBar、ControlBar、FreeGamePanel、HelpOverlay
  scenes/     主場景：Slot53.scene
  textures/slot53/ PNG 素材（symbols/、ui/）、Auto Atlas `.pac` 與 ATTRIBUTION.md
  fonts/      Noto Sans TC Regular / Bold 子集 TTF 與 .meta
tools/        素材產生（generate-assets.mjs）、字型子集（build-fonts.mjs）、Auto Atlas 設定（build-atlas.mjs）、
              序列化檔產生（build-slot53-assets.mjs）、參照驗證（verify-refs.mjs）
tests/        純邏輯測試（Node 執行，不依賴 Cocos）
docs/         本規格、組裝清單與後續規格
```

- 遊戲設定檔集中於 `assets/scripts/common/slot53Config.ts`，前端、假後端與測試共用同一份。
- `server/` 不得依賴 `slot53/`（前端目錄），也不得 import `cc`，確保判定邏輯可獨立測試、之後可搬到真後端。
- `slot53/` 腳本以 `@property` 參照 prefab 節點／元件，不再程式生成靜態 UI 節點；`common/uiKit.ts` 只留格式化等純工具。
- 前端不得計算中獎、不得自行加減餘額；所有金額以假後端回傳為準。
- 之後 5×5 與捕魚機沿用 `common/` 與 `server/` 的介面形狀，本款先把介面定好。

### 假後端介面

```ts
interface SpinRequest {
  bet: number;                 // 總下注
  debugScenario?: DebugScenario; // 僅 debug 模式
}

interface LineWin {
  lineIndex: number;           // 0-9
  symbol: SymbolId;
  count: number;               // 3/4/5
  amount: number;              // 已乘本局倍率（免費局倍率套用到連線派彩）
  cells: [number, number][];   // [欄, 列]，供前端高亮
}

interface SpinResult {
  grid: Cell[][];              // grid[欄][列]，列 0 為最上排
  lineWins: LineWin[];
  scatterCount: number;
  scatterWin: number;          // 已乘本局倍率（免費局倍率套用到 Scatter 派彩）
  collectedMoney: number;      // 本局收集到的金錢符號總額：未乘倍率，即實際派彩（v1.1）
  multiplier: number;          // 本局套用的倍率（基本局為 1；只套用於連線與 Scatter）
  totalWin: number;            // 本局總派彩 = lineWins 合計 + scatterWin + collectedMoney
  balanceAfter: number;
  freeGame: {
    active: boolean;
    remaining: number;         // 剩餘免費次數（本局扣掉後）
    totalWin: number;          // 本輪免費遊戲累積派彩（含倍率調整後的實際派彩）
    progress: number;          // 收集進度 0 到（門檻−1）；滿 6 升級後歸零；結束局回傳該局計算值
    triggered: boolean;        // 本局觸發
    retriggered: boolean;      // 本局再觸發
    justEnded: boolean;        // 本局是最後一次免費遊戲
  };
}
```

- 免費遊戲結束局（`justEnded = true`）的 `progress` 回傳該局計算值；假後端內部立即重置，下一局基本局回傳 `multiplier = 1`、`progress = 0`。

- 假後端持有 session 狀態：餘額、免費遊戲剩餘次數／倍率／進度。前端只送下注意圖。
- 基本局：驗證下注與餘額 → 扣款 → 生成盤面 → 判定 → 派彩入帳 → 回傳。
- 免費局：不扣款，下注沿用觸發當局的下注，前端送出的 bet 忽略。
- 模擬延遲 150–400ms（隨機），用 Promise 回傳，形狀像真的 API。
- 餘額不足回傳錯誤（自訂錯誤碼即可），前端顯示提示並提供「補充示範點數 +10000」按鈕，走假後端介面加點，不直接改前端數字。
- 初始餘額 100000。

### RNG

- 可種子化（mulberry32 或同級），預設種子用 `Date.now()`，測試與 debug 可固定種子。
- 盤面生成：每格依權重表獨立抽符號（v1 不做轉輪條，README 說明取捨）。

## 玩法規則

### 盤面與連線

- 5 欄 × 3 列，10 條連線，左起連續 3 個以上相同符號派彩，只賠最高一組（同線不重複計）。
- 連線定義（每欄的列位置，0 上／1 中／2 下）：
  1. 1-1-1-1-1
  2. 0-0-0-0-0
  3. 2-2-2-2-2
  4. 0-1-2-1-0
  5. 2-1-0-1-2
  6. 0-0-1-0-0
  7. 2-2-1-2-2
  8. 1-0-0-0-1
  9. 1-2-2-2-1
  10. 1-0-1-0-1

### 符號與賠付

賠付為「線注倍數」，線注 = 總下注 / 10。

| 符號 | 名稱 | 3 連 | 4 連 | 5 連 | 權重 |
|---|---|---|---|---|---|
| PLANET | 星球 | 50 | 200 | 1000 | 3 |
| SHIP | 採礦船 | 25 | 100 | 400 | 4 |
| ROVER | 探測車 | 15 | 60 | 250 | 5 |
| DRILL | 鑽頭 | 10 | 40 | 150 | 6 |
| CRYSTAL | 水晶 | 8 | 25 | 100 | 8 |
| GOLD | 金礦 | 5 | 20 | 80 | 10 |
| SILVER | 銀礦 | 4 | 15 | 60 | 12 |
| COPPER | 銅礦 | 3 | 10 | 40 | 14 |
| WILD | 核心能源 | — | — | — | 3 |
| SCATTER | 傳送門 | 見下 | | | 3 |
| MONEY | 星幣 | 見下 | | | 3 |

- WILD 代替所有一般符號，不代替 SCATTER 與 MONEY；整線 5 個 WILD 以星球 5 連計。
- 同一線同時可判一般符號與 WILD 開頭時，取金額高者。

### Scatter 與免費遊戲

- SCATTER 任意位置 3／4／5 個：派彩總下注 ×2／×10／×50，並觸發免費遊戲 8／12／15 次。
- 免費遊戲中再出現 3 個以上：再觸發，次數累加，派彩照付。
- 免費遊戲下注固定為觸發當局下注，期間不可改下注。

### 金錢符號收集與倍率進度

- MONEY 符號帶金額，金額 = 總下注 × 倍數，倍數依權重抽：0.2（35%）、0.5（30%）、1（25%）、2（8%）、4（2%）。
- 基本局：盤面上有至少 1 個 WILD 時，收集全部 MONEY 金額派彩；沒有 WILD 則不派彩。WILD 多個不重複收集。
- 免費局：MONEY 自動收集（不需 WILD），且每個被收集的 MONEY 使進度 +1；進度滿 6，倍率 +1（上限 ×10），進度歸零。倍率升級從下一局開始套用，不回溯本局。
- 免費局倍率只套用到連線與 Scatter 派彩，不套用到收集金額；`collectedMoney` 即實際派彩。
- `totalWin = lineWins 合計 + scatterWin + collectedMoney`。
- 基本局倍率恆為 ×1，進度不累積。

### 下注

- 總下注檔位：10、20、50、100、200、500，預設 50。操作列 +/- 切換檔位。
- 免費遊戲期間下注鎖定顯示觸發下注。

### 大獎分級（演出用）

- 本局派彩 / 總下注 ≥ 15：BIG WIN 演出。
- ≥ 40：MEGA WIN 演出。
- 演出可點按跳過，跳過後直接顯示最終金額。

## 畫面與演出

### 版面（1280×720，v1.2 沿用步驟 2 配置）

- 上方：遊戲名、餘額、下注、贏分。
- 中央偏左：5×3 轉輪區，格子約 150×150（實際 150×150、間距 8），機台外框感。
- 下方操作列：下注 -/+、開始大按鈕、自動、加速三段鈕（一般／快／急速，點擊循環；轉動中也可按但下一轉生效）、音效開關、說明（賠付表）按鈕。
- 右側欄（約 260 寬）：免費遊戲資訊（剩餘次數、倍率、進度條、累積贏分，預設隱藏）＋目前下注與線注說明小字。
- 背景：深色星空 PNG（`ui/bg_stars.png`，固定星點，不依賴外部素材）。

### 視覺原則（v1.2：全 prefab + PNG）

- 靜態 UI 全部用 prefab + PNG 組裝，Cocos 腳本以 `@property` 參照節點／元件，不在程式生成靜態 UI 節點；prefab 與 scene 由編輯器產生，不手寫序列化檔（組裝步驟見 `docs/EDITOR-ASSEMBLY.md`）。
- UI 圖檔放 `assets/textures/slot53/ui/`：背景星空、面板（9-slice）、按鈕 normal／pressed／disabled（9-slice，另含主要按鈕金色組）、高亮框（步驟 3.5 後保留素材但中獎改無框呈現未使用）、進度條底／填充、遮罩；配色集中於 `assets/scripts/common/theme.ts`。
- 按鈕事件全部在程式碼綁定（`Button.EventType.CLICK`），不使用編輯器 Click Events；按鈕以 `Button` 的 SPRITE transition 切換 normal／pressed／disabled 圖。
- 例外（保留動態生成）：ReelView 以 Symbol prefab 動態 `instantiate` 5×3 格；HelpOverlay 的賠付表／連線小圖／規則內容列依 `slot53Config.ts` 動態生成，框架與標題為 prefab 靜態節點。
- 11 種符號圖示放 `assets/textures/slot53/symbols/`，透明底 256×256，為 game-icons.net 外部素材（作者 Lorc／Delapouite／Willdabeast，CC BY 3.0；見 `assets/textures/ATTRIBUTION.md`）；`tools/generate-assets.mjs` 不再產生或覆寫 `symbols/`。步驟 3.6 重做為**各自獨立輪廓、不靠顏色區分**（壓暗與縮小仍可辨識）：星球＝帶環行星；採礦船＝火箭／飛船；探測車＝車體＋兩輪＋天線；鑽頭＝錐形鑽頭；水晶＝尖簇晶體；金礦＝金磚堆（底二上一階梯）；銀礦＝單塊切角大銀錠＋菱形印記（與金磚堆不同形）；銅礦＝不規則多邊形深灰岩塊（多切面岩體＋暗描邊）表面帶明亮銅橙礦脈與銅色礦粒鑲嵌（步驟 3.8 改礦石塊，與金磚梯形、銀錠規則形、水晶尖簇明顯不同；壓暗仍可辨形狀與礦脈）；WILD＝發光星芒核心；SCATTER＝厚環形傳送門＋深色門洞漩渦；星幣＝金幣加五角星；顏色對比同時拉開（金黃／銀白藍／銅橙紅）。

### 符號視覺（v1.2：PNG + Symbol prefab；步驟 3／3.1 無文字化）

- `Symbol.prefab`：`SymbolView` 以 `@property` 參照 icon（Sprite）、amountLabel（Label）、specialLabel（Label）；`setSymbol(cell, spriteFrame, bet?)`、`setHighlight(on/off)`（僅符號放大）介面固定。**步驟 3 移除 `NameLabel`、步驟 3.1 移除 `Highlight`**：符號改為透明底無框圖示（11 張 PNG 重新產生：無名牌、無文字、圖形自動裁切置中填滿 256×256），`Icon` 150×150 填滿格子，只保留 MONEY 的 `AmountLabel`（金額，文字描邊 `#050818` 寬 4）與 WILD／SCATTER 的 `SpecialLabel`（文字 `WILD`／`SCATTER`，Bold 字級 15、文字描邊 `#050818` 寬 4、Sorting2D 300）。步驟 3.10 修正：MONEY 不加底色（已移除 AmountBg／amount_bg.png），`SymbolView.setSymbol` 每次重設圖示 scale／位置（MONEY／WILD／SCATTER 圖示 0.78 倍、y=17 上移；其他符號 1.0 倍置中，pool 重用不殘留），MONEY 金額 Label 與 WILD／SCATTER 文字標籤位於圖示下方 y=-52 格子內，不重疊；`SpecialLabel` 只對 WILD／SCATTER 顯示，其他符號維持無文字。
- `SymbolLibrary` 元件集中 11 個符號 SpriteFrame（欄位名對應符號），提供 `getFrame(symbol)`；ReelView 的 `setGrid` 向 SymbolLibrary 取圖。
- 一般符號不顯示名稱；WILD／SCATTER 圖示下方顯示「WILD」「SCATTER」文字標籤（Bold 字型＋深色描邊），MONEY 顯示金額；說明彈窗賠付表的符號名稱仍保留（文字說明用）。
- **步驟 3.5 中獎呈現改無框（對照 sample 做法）**：sample 的做法 沒有矩形高亮框，而是 `setBlack` 旗標把非中獎格壓黑（`SymbolState.Black → DIM_COLOR`）、中獎格切 `WinAnimation` 播符號自帶的發光框動畫；本專案無 spine，改以「中獎符號保持原亮度＋輕微放大脈動（`SymbolView.setHighlight` repeatForever，1.0↔1.04；150×1.04＝156＜格距 158 不重疊）＋其餘符號壓暗（`SymbolView.setDimmed`，乘色 `RGB(60,64,80)` 明顯變暗）」呈現，不再動態建立 `Highlight_*` 矩形框與 `highlightFrame` 參照；`ReelView.presentWinningCells(cells)` 統一控制，逐線輪播只亮該線、多線輪播完全線中獎一起亮，兩種階段非中獎格都維持壓暗；星幣／Scatter 階段以累加中獎格同一方法呈現；`clearHighlights()` 僅在轉動開始／無中獎時全部還原。Scatter 期待演出改為**垂直能量通道**（舊矩形框、四角角標與徽章全部移除，`anticipation_frame.png` 已刪除）：所有光效在 Mask 外 `Effects` 特效層以 **PNG Sprite** 分層顯示（不使用 Graphics 程序繪製；資產由 `tools/generate-assets.mjs` 產生：`fx_curtain`／`fx_streak`／`fx_rail_cyan`／`fx_rail_purple`／`fx_arc_line`／`fx_comet_cyan`／`fx_comet_purple`／`fx_port`／`fx_particle_cyan`／`fx_particle_purple`／`fx_warm_flash`，由 `ReelView` 的 `@property SpriteFrame` 參照）：光幕＋速度紋（195/196）→符號（200）→引力連線（208）→已停 SCATTER（220）→雙軌光束（270）／彗星（271）／投射光口（272）／粒子（274）→暖金閃光（276），全部收在 782×466 盤面內緣內、不溢到 UI、不被單欄 Mask 裁切。光幕半透明青藍、兩側與上下偏亮、中央透深藍，帶順捲動方向速度紋；雙軌為白亮核心＋青藍外暈、靠欄間縫隙，1–2 段彗星光束帶拖尾追逐，無上下橫線改上下內緣投射光口（雙軌全程直線，第 5 欄右軌僅限制在盤面內緣、不內縮）；粒子為青白星塵、單欄同時 ≤12 顆且不等速漂移；引力連線為細亮弧線，自已停 SCATTER 本體外繞行、不劃過 SCATTER 本體，連向近側光軌；空檔只熄光效（淡出 ≤ 當檔空檔，急速直接熄滅）且連線不指舊欄。最後一個未停欄位強階：雙軌與粒子轉青白＋電紫、光束更密流速加快，光幕／投射光口維持青藍；集滿以成功暖金短暫閃光與光效淡出、壓暗解除及脈動回 1.0 同步退場；急停／強制中斷接既有 `AnticipationController.onQuickStop` 入口 0ms 中斷所有光效與 transition/tween 硬復原無殘留。聚光燈維持壓暗其餘欄非 SCATTER 符號（含 WILD／MONEY，只改明暗乘色、不動金額數值字樣），已停 SCATTER 脈動 1.0↔1.05（強階 1.0↔1.08、絕不超過 1.08），聚焦欄符號中心微縮 5% 並平滑復原（取消時硬復原）。線贏分文字 `LineWinLabel` 放在盤面下方間隙（y=-245、邏輯字級 16、排序 360），不被盤面遮擋。
- 步驟 3.2：11 張符號 PNG meta 關閉 trim（`trimType=none`、width/height=rawWidth/rawHeight=256、trim/offset=0、vertices 完整 raw 矩形），`Symbol.prefab` Icon Sprite `_isTrimmedMode=false`，避免 trim 後非正方形 rect 被 150×150 固定節點拉伸；任何參照 `textures/slot53/symbols/` SpriteFrame 的 Sprite（含未來賠付表小圖示）顯示長寬比必須等於原始圖。
- 所有素材來源與授權寫在 `assets/textures/ATTRIBUTION.md`；UI 圖檔由 `tools/generate-assets.mjs` 程式自製可重跑，11 符號圖示為 game-icons.net 外部素材（CC BY 3.0，Lorc／Delapouite／Willdabeast），`generate-assets.mjs` 不覆寫 `symbols/`。

### 文字清晰化、字型與 2D 排序最佳化（v1.3／步驟 2.6）

- 跑版修正：全畫面靜態 Label 視覺範圍不得超出父面板／按鈕（步驟 3 已移除 Symbol 名稱標籤，改為無文字圖示）。
- 文字清晰化：全部 Label（含 HelpOverlay 動態生成）節點 scale = 0.5、fontSize／lineHeight／UITransform 尺寸加倍，視覺大小與位置不變；動態標籤走同一 helper。
- 字級與色票統一（CHAR 圖集最佳化）：邏輯字級統一為 13／15／16／20／24／30（輸出 26／30／32／40／48／60），文字色票統一為 `#F4F7FF`／`#9FB2DB`／`#6F82AD`／`#DEB969`（強調金）／`#1F1500`（步驟 3.10 配合扁平單色風將 `#FFD166`、`#4FE09A` 統一為強調金／次要文字）；`tools/build-slot53-assets.mjs` 與 `tools/verify-refs.mjs` 皆檢查統一表。
- CacheMode：全部 Label `cacheMode = CHAR`（引擎 `Label.CacheMode.CHAR = 2`）。
  - CHAR 圖集容量：stock 引擎 `cocos/2d/assembler/label/letter-font.ts` 固定單一 `LetterAtlas(1024, 1024)`，與 `dynamicAtlasManager`（僅 SpriteFrame／BITMAP）無關；在高 `view.getScaleX()` 預覽下 2x 字級會填滿並出現 warning 12100（控制列文字消失）。**本專案採用自訂引擎**（`<cocos-install>`），只把 `letter-font.ts` 的 `_atlasWidth`／`_atlasHeight` 改為 2048（其餘引擎邏輯不動）；修改後需於編輯器 **開發者 → 編譯引擎** 重編再預覽。調查、估算（調整前後組合數與快取項目數）與重編步驟見 `docs/notes/CHAR-ATLAS-CAPACITY.md`；不得以改 cache mode 繞過。
- 字型：Noto Sans TC（OFL 1.1）可變字型以 fontTools 實例化 Regular(400)／Bold(700) 並子集化為 TTF（`assets/fonts/NotoSansTC-Regular.ttf`、`NotoSansTC-Bold.ttf`，各約 270 KB；`tools/build-fonts.mjs` 可重跑）。標題／數值／按鈕／符號名稱等粗體標籤直接參照 Bold 字型檔，不用 `isBold` 假粗體或描邊；一般標籤用 Regular。授權與來源記在 `assets/textures/ATTRIBUTION.md` 與 `docs/licenses/OFL-NotoSansTC.txt`。
- Sorting2D（`cc.Sorting2D`，引擎 3.8.8 API：`sortingLayer`＋`sortingOrder`，內建 sorting layer 只有 default id 0）：全部 Sprite 與 Label 掛 Sorting2D，以 default layer + sortingOrder 分層：背景 0；面板 100、卡片/次面板 110、按鈕底 120、進度條底 130／填充 131；符號圖示 200；期待能量通道分層（PNG Sprite）：光幕 195、速度紋 196、引力連線 208、已停 SCATTER 220、雙軌光束 270、彗星 271、投射光口 272、粒子 274、暖金閃光 276；文字 300；彈窗依序遮罩 400、面板 410、關閉按鈕 415、彈窗文字 420／關閉按鈕文字 425（動態連線小圖 Graphics 415）；免費遊戲報獎畫面：暗角 450、高亮 SCATTER 460／文字 462、星軌 470、星盤 480、宣告卡 490／飾角金線 491–492／膠囊 493／卡片文字 500、掃光 515、星塵 525、飛入金點 530、提至遮罩上的跳過鈕 540。視覺前後關係不變，按鈕事件仍由程式綁定不受影響。
- 模組啟用：Feature Cropping 的 2D Rendering Sorting 模組 key 為 `"sorting-2d"`（引擎 `editor/engine-features/render-config.json`／`cc.config.json`），必須列在 `settings/v2/packages/engine.json` 的 `modules.includeModules`（依賴 `"2d"`）；否則 runtime 會找不到 `cc.Sorting2D` 並移除元件。`tools/verify-refs.mjs` 會檢查模組啟用狀態與 Sorting2D 元件一致，未啟用即失敗。
- Auto Atlas：`symbols/slot53-symbols.pac`（11 符號）與 `ui/slot53-ui.pac`（14 UI 圖，不含背景），max 1024×1024、padding 2、MaxRects、不允許旋轉；`bg_stars.png` 設 `packable=false` 獨立不進圖集。9-slice border 保存在 PNG 的 SpriteFrame userData，Auto Atlas 打包後保留。`tools/build-atlas.mjs` 可重跑。
- 注意：Cocos Creator 3.8 Auto Atlas 於**建置**時才實際合圖，編輯器預覽仍使用碎圖（官方文件）；預覽 Stats 的 DC 量測以 Sorting2D 分層後同材質合批為準，圖集合批效果需建置後觀察。

### 步驟 3：串假後端與演出流程

- 前端 `Slot53App` 建立 `Slot53Server`（`server/` 不 import cc），所有盤面、`lineWins`、`scatterWin`、`collectedMoney`、`totalWin`、`balanceAfter`、免費遊戲狀態一律以 `spin()` 回應與 `getSnapshot()` 為準；前端不自行計算結果或改餘額。
- 基本局按開始／空白鍵：先扣注顯示（`balance - bet`）、轉輪立即開始轉，送出 `spin()`；收到回應且達到最短轉動時間後依序停輪。餘額不足時只顯示提示「餘額不足」，不送出請求。
- 轉動中鎖定下注與其他按鈕（開始鍵文字改「停止」／演出中改「跳過」）；點擊畫面、開始鍵或空白鍵可快速停輪／跳過演出。自動模式進行中鎖定下注（－／＋不可按），加速鈕仍可切換且下一局生效；自動鈕可隨時按停止，說明頁在自動模式下可開啟（先停自動，轉動中待本局結束後開啟）。
- 加速三段（對照 sample 行為；參數集中 `assets/scripts/common/speedTiers.ts`，不再各處乘係數）：**一般／快／急速**（預設一般）；按鈕隨時可切換，但**每轉開始鎖定當下檔位**（轉動中切換下一轉生效；免費遊戲逐局各自鎖定，切換下一免費局生效；期待期間切換加速則目前期待欄不重算，下一欄或下一局生效），加速全程適用免費遊戲。快／急速會把五欄起轉與停輪錯開歸零（同時起停）、輪帶速度提高、最短轉動與停輪動畫縮短，其餘演出與等待依三段表縮短但**不自動跳過**（BIG/MEGA、橫幅仍可手動點擊／空白鍵跳過）。各階段時長（毫秒，一般／快／急速）：輪帶速度 1600／2400／3600 px/s、起轉錯開 150／0／0、最短轉動 700／530／310、停輪間隔 150／0／0、單欄停輪 300／220／100、Scatter 期待欄停輪總延長（含減速段）900／500／200、期待落空空檔 150／90／40、逐線輪播每線 600／300／200 與線間 80／40／27、星幣飛行 260／130／87 與間隔 90／45／30、Scatter 跑分 450／225／150、BIG/MEGA count-up 1200／600／400 與停留 800／400／267、免費局間隔 500／300／150、自動模式下一局間隔 700／450／250、免費觸發橫幅 1500／750／500、免費結算橫幅 1800／900／600、提示 1400／700／500。
- 轉輪：每欄 8 個 Symbol prefab 物件池（Mask 只裁切轉動中的輪帶），向下滾動、依序停輪；起轉時由 `common/reelStrip.ts` 的 `planSpinStart` 把目前可見 3 格的 SymbolView 原樣搬到新輪帶索引 0..2，**起轉瞬間可見符號保持原盤面不替換**，緩衝槽先放裝飾符號，最新符號由上方捲入。停輪開始即由 `planStop` 把後端 `grid` 該欄排進停輪位置（挑可視區外的 SymbolView 當最終列），停輪動畫結束可見 3 格正好是 grid，**停輪後不再 setGrid／setSymbol 替換可見符號**；急停對照 sample 新版改為立即落位（`ReelView.snapToResult` → `snapColumn`）：直接寫入最終盤面、停掉殘留 tween／縮放／壓暗並讓 pending 停輪 Promise 立即收尾，不播減速與落地彈跳；未起轉欄位（起轉錯開中）、正常停輪中與期待鏈中的欄位全部對齊 grid，已停妥欄位也重新對齊確保盤面一致；按下急停後仍在等後端回應時，回應一到即立即落位；錯誤／初始對齊同樣走 `snapColumn`。停輪前至少再轉 4 格；SCATTER 期待由純邏輯 `common/anticipation.ts`（`AnticipationController`）驅動：任一欄停妥後已停欄位累計 SCATTER 嚴格 `=== 2` 且仍有未停欄位即進入期待（不限欄號；1 顆直接跳 3 顆不觸發），單欄聚焦以垂直能量通道取代矩形框（光幕＋速度紋、引力連線、雙軌彗星光束、上下投射光口、星塵粒子、暖金成功閃光；細節見符號視覺段落），期待欄停輪總延長（含減速段；前段中高速、尾段逐格煞車，急速單段簡短減速）依檔位 900／500／200ms；落空立即熄光效（淡出 ≤ 空檔，急速直接熄滅，連線不指舊欄）進入一般 150／快 90／急速 40ms 空檔（期間壓暗與已停 SCATTER 脈動維持），空檔後二次檢查該欄仍未停且轉動中才接棒（已停妥不亮光效；無可接棒欄位且 <3 顆走最終落空收尾；空檔期間集滿 3 顆取消接棒走集滿收尾）；集滿第 3 顆停穩當下解除光效／壓暗、脈動平滑回 1.0、單顆閃光＋暖金短暫閃光，剩餘欄位正常停輪，全部停穩後才由既有狀態機播觸發／再觸發橫幅；急停立即結束期待延長、0ms 清除光效／壓暗／脈動、取消接棒計時器並立即落位到最終盤面，最終盤面 3+ SCATTER 仍正常觸發。五欄起轉一般由左至右錯開 150ms，快／急速同時起轉；轉動中的裝飾 MONEY 不顯示金額（無後端倍數）；急停只跳過轉動演出，進入報獎前重置旗標確保演出不被跳過。
- 贏分：依序輪播每條中獎線（只亮該線符號＋其餘壓暗＋顯示「第 N 線 符號 ×數量 +金額」），多線輪播完後全部中獎線符號一起亮＋脈動、非中獎維持壓暗（無框呈現）；星幣收集時星幣飛向贏分區並累加顯示（收集格同列中獎亮、其餘壓暗）；Scatter 同法；贏分數字 count-up；`totalWin / bet ≥ 15` 顯示 BIG WIN、`≥ 40` 顯示 MEGA WIN 全屏字樣＋count-up，可點擊／空白鍵跳過。
- 免費遊戲：Scatter 觸發顯示全屏提示（獲得次數）；自動連續免費轉動、不扣餘額、下注鎖定觸發金額；右側面板顯示剩餘次數／目前倍率／收集進度／免費總贏分（全部來自後端回應）；再觸發以 toast 提示並累加次數；倍率升級下一轉生效且面板即時更新；最後一局顯示結算（免費總贏分）後回基本局並更新餘額。
- 測試用 URL 參數（不影響一般遊玩）：`?scenario=trigger-free`、`?scenario=big-win`、`?scenario=wild-collect`、`?scenario=retrigger`（可逗號串接，依序套用於接下來的基本局／免費局，例如 `?scenario=trigger-free,retrigger`）；`?seed=123` 固定種子；`?balance=10` 指定初始餘額（測試餘額不足）。

### 轉輪演出

- 按下開始：一般檔五欄依序滾動（符號由上往下捲），依序停輪，間隔約 0.15 秒；快／急速五欄同時起停並縮短時長（見上方加速三段表）。
- 停輪結果必須與假後端回傳盤面完全一致，演出不自行決定結果。
- 任一欄停妥後已停欄位累計 2 個 SCATTER 且仍有未停欄位時，進入單欄聚焦期待演出：青藍垂直能量通道（光幕＋速度紋、雙軌彗星光束、投射光口、星塵粒子與引力連線）亮起即將停下的一欄，聚光燈壓暗其餘欄非 SCATTER 並讓已停 SCATTER 脈動，聚焦欄符號微縮 5%；空檔只熄光效且連線不指舊欄，最末欄強階轉青白＋電紫，集滿暖金閃光或最終落空收尾，急停 0ms 硬復原不殘留。
- 演出中鎖定下注與開始（自動模式除外）；點按畫面或空白鍵可加速停輪／跳過贏分演出。
- 空白鍵 = 開始／跳過，手機點按開始按鈕。

### 中獎演出

- 有連線中獎：逐線高亮（中獎符號保持原亮度＋輕微放大脈動，其餘符號明顯壓暗；無矩形框避免相鄰重疊），每線約 0.6 秒循環，贏分數字跳字累加到總贏分；輪播完全部中獎符號維持亮與脈動，直到下一轉開始才全部還原。
- MONEY 被收集：金額飛向贏分欄或 WILD 位置，伴隨音效。
- 觸發免費遊戲：全屏提示（次數），點按或 1.5 秒後自動進入；結束時顯示本輪總贏分結算畫面。
- 倍率升級：進度條滿時播放升級提示，倍率數字跳動。

### 自動與加速

- 自動：按鈕切換開關（自動／停止自動），開啟後連續自動轉動至玩家手動停止、餘額不足或開啟說明頁；每局（含免費遊戲與所有橫幅）完全結束回到 IDLE 後，依目前速度檔位等待 `autoNextSpinGapMs`（一般 700／快 450／急速 250ms）自動下一局。免費遊戲期間自動狀態持續；免費局結束後若自動仍開啟，回基本局繼續。餘額不足時停止自動並顯示「餘額不足」提示（提示後不再排下一局）。開啟說明頁：若在回合間隔按說明，立即停自動並開說明；若在自動轉動／演出中按說明，先停自動，待本局完整結束後開說明頁。自動期間鎖定下注調整，加速仍可切換且下一局生效；手動開始、快速停輪、跳過演出沿用既有行為，自動與手動共用狀態機守衛，不會同時啟動兩局。
- 加速：一般／快／急速三段（對照 sample 的 3 段速 + 每轉鎖定），狀態存本機（localStorage 或 Cocos sys.localStorage）。

### 音效（程序化合成）

- 需要：按鈕、轉輪滾動、停輪、連線中獎、SCATTER 落下、收集金幣、免費遊戲觸發、大獎、倍率升級。
- WebAudio oscillator + gain envelope 合成，音量克制；首次互動後才初始化 AudioContext；靜音開關存本機。

### 說明／賠付表

- 彈窗顯示：連線圖（10 線）、符號賠付表、SCATTER／免費遊戲規則、收集與倍率規則。內容從設定檔讀，不寫死兩份。
- v1.2：`HelpOverlay.prefab` 提供框架、標題、遮罩與關閉按鈕（prefab 靜態節點）；連線小圖、賠付表與規則文字由 `HelpOverlay` 依 `slot53Config.ts` 動態生成到三個內容容器。開啟時底層按鈕不可點。步驟 3.6：賠付表每個符號列左側加 22×22 小圖示，透過往上找 Canvas 的 `SymbolLibrary.getFrame(symbol)` 使用與盤面同一批 SpriteFrame（透明底、無框、正確長寬比，Sorting2D 415），名稱文字緊接圖示右側。

### Debug 模式

- 網址參數 `?debug=1`（或 `?debug`）顯示 debug 面板；`?debug=0` 強制關閉；本機（`localhost`／`127.0.0.1`／`::1`）或編輯器預覽（`CC_EDITOR`）未指定 `?debug=0` 時預設顯示。一般玩家在遠端頁面看不到。
- 面板實作在 `assets/scripts/slot53/DebugPanel.ts`，以瀏覽器 DOM 浮層（右上角、可收合）建立，不改 prefab／scene；`Slot53App.onDestroy()` 會移除面板與計時器。
- 功能：
  - 顯示目前狀態：狀態機、餘額、下注、目前 seed、免費遊戲狀態、加速檔位、自動開關。
  - 固定種子：輸入數字並套用 `server.setSeed()`（僅 IDLE 可套用，下一轉生效；狀態列顯示實際使用的 seed）。
  - 強制下一局情境佇列：按鈕排入 `trigger-free`／`big-win`／`wild-collect`／`retrigger`，面板顯示佇列並可點擊移除或清空；`retrigger` 僅免費局有效（可先排 `trigger-free` 再排 `retrigger`）。佇列依序套用於接下來每局（含免費局），由假後端生成對應盤面，前端不改畫面。
  - 加點：`+100`／`+1,000`／`+10,000` 呼叫 `server.addCredits()`（僅 IDLE 且說明頁關閉時可加點），同步餘額與 TopBar。
  - 快速操作：直接切換加速檔位（一般／快／急速，仍遵守下一轉生效），以及自動模式開關（使用與 ControlBar 相同的 `handleAutoPress` 守衛）。
- Debug 面板開啟時（或網址已帶 `scenario`）Slot53Server 以 `debugMode: true` 建立，讓面板後續排入的情境生效。
- 用途：自己實測與展示，不用等隨機觸發。

## 狀態機

前端流程狀態（`Slot53App` 使用 `StateMachine`）：`IDLE → REQUESTING → SPINNING → PRESENTING_WIN → (BANNER / FREE_GAME_WAIT) → IDLE`

- IDLE：可下注、開說明、按開始；餘額不足只提示不送請求。
- REQUESTING：已扣注顯示、轉輪已開始轉，等假後端回傳；操作鎖定（開始鍵為停止）。
- SPINNING：收到回應後等待最短轉動時間並依序停輪；可按急停播放短時收輪動畫（一般速度逐欄錯開、快／急速同時收，含小幅回彈；不再瞬移到結果）。
- PRESENTING_WIN：連線輪播／星幣收集／Scatter／BIG WIN／MEGA WIN 演出，可跳過；結束後餘額更新為後端 `balanceAfter`。
- BANNER：免費遊戲觸發改播 `FreeGameIntro` 報獎宣告卡（入場 → 待機 → 退場金點飛向剩餘次數格；入場中點擊／空白只略過入場落定待機，待機再點退場，退場中忽略；退場完成才交接下一轉並設 ACTION_GUARD）；免費遊戲結算與 BIG／MEGA WIN 仍用全屏橫幅，可點擊或空白鍵跳過；再觸發改播輕量橫幅「+N 次免費旋轉」。
- FREE_GAME_WAIT：免費局間隔一般 0.5 秒、快 0.3 秒、急速 0.15 秒，之後自動送下一局免費轉動（每局開始重新鎖定加速檔位）。
- 免費遊戲期間自動連續進行，下注鎖定觸發金額、不扣餘額；任何狀態下重複按開始不得重複送請求。

## 測試

純邏輯測試（Node 執行，指令寫進 README，例如 `npm test`）：

1. 連線判定：3／4／5 連、WILD 代替、WILD 開頭取高者、斷線不派彩。
2. SCATTER：3／4／5 個的派彩與免費次數（8／12／15）、再觸發累加。
3. 收集：基本局無 WILD 不收集、有 WILD 全收集、多 WILD 不重複；免費局自動收集；免費局倍率不套用到收集金額。
4. 倍率進度：滿 6 升級、下一局套用、上限 ×10、免費結束後重置。
5. 錢包：扣款、派彩、餘額不足錯誤、免費局不扣款、加點。
6. 固定種子重現：同種子同序列盤面。
7. 模擬：兩個種子各跑 10 萬局基本局（含免費局），輸出連線命中率、任意中獎率、免費觸發率、基本局／免費局 RTP 分拆、平均每次免費遊戲局數與總贏（倍數）、總 RTP。免費派彩計入分子、分母只計基本局下注。目標區間見步驟 1.5。
8. debug 情境：`big-win` 的 `totalWin / 總下注 ≥ 15` 必須成立（數值調整後仍需成立）。

### 型別／引用檢查（步驟 3.3 補強）

- `npm run typecheck`（`tsc --noEmit -p tsconfig.typecheck.json`）：真正的 TypeScript 型別與識別字解析，涵蓋 `assets/scripts/**/*.ts` 與 `tests/**/*.ts`（排除 `sample/`）；使用 `temp/declarations` 的 Cocos 型別宣告、`skipLibCheck` 避開引擎 `.d.ts` 自身錯誤、`lib` 補 ES2020＋DOM、`@types/node` 供測試使用；可抓未定義識別字、漏 import、匯出成員不存在與改名後殘留引用。先前僅做 `stripTypeScriptTypes` 語法解析，抓不到 `ReferenceError: createStripState is not defined` 這類漏 import；步驟 3.3 已補回 `ReelView.ts` 的 `createStripState` import，並以 `--noUnusedLocals`／`--noUnusedParameters` 掃過全專案無殘留未用符號（引擎宣告層除外）。之後每步報告都要附 `npm run typecheck` 結果。

### 序列化參照驗證（步驟 2.5 後半）

- `node tools/verify-refs.mjs`：掃描 `Slot53.scene` 與 5 個 prefab，檢查所有 `__id__`／`__uuid__` 參照、`@property` 非空指派、Button 三態、節點階層與 EDITOR-ASSEMBLY.md 一致、隱藏節點與空容器（HelpOverlay 動態內容）狀態、PNG meta sprite-frame 與 9-slice border；步驟 2.6 另檢查全部 Label scale=0.5／fontSize=原值×2／cacheMode=CHAR／Regular 或 Bold 字型正確／邏輯字級與文字顏色在統一表內／視覺不超出父面板、符號名稱標籤寬度不超格、Sorting2D 100% 覆蓋與分層順序、Auto Atlas `.pac` 與 SpriteFrame 覆蓋（背景獨立）、字型子集檔與 meta。必須 PASS。

### 模擬結果（v1.1 最終數值，2026-12-23）

種子 `20261223` 與 `20261224`，每局下注 50，各 10 萬局基本局：

| 指標 | 目標 | 種子 20261223 | 種子 20261224 |
|---|---|---|---|
| 總 RTP | 88–102% | 98.30% | 97.66% |
| 基本局 RTP | 55–75% | 69.02% | 69.64% |
| 免費局 RTP | — | 29.28% | 28.02% |
| 免費觸發率（每基本局） | 1.8–2.8% | 2.37% | 2.41% |
| 任意中獎率（基本局） | 30–45% | 43.16% | 42.80% |
| 連線命中率（基本局） | — | 27.01% | 26.80% |
| 平均每次免費遊戲局數 | — | 10.91 | 10.67 |
| 平均每次免費遊戲總贏 | 6–14 倍總下注 | 12.33 倍 | 11.64 倍 |

最終數值：WILD 權重 3、MONEY 權重 3、MONEY 倍數 0.2（35%）／0.5（30%）／1（25%）／2（8%）／4（2%）、進度門檻 6、倍率上限 10、SCATTER 免費次數 8／12／15、其餘權重與賠付表同 v1。

## 實作步驟（分步 commit，每步回報）

- **步驟 0**：確認專案環境。需要一個 Cocos Creator 3.8.8 空白專案；若目前目錄不是，先停下來回報，由使用者建立專案後再繼續。確認 git 已初始化。
- **步驟 1**：骨架與純邏輯。目錄結構、設定檔（符號／賠付／權重／連線）、RNG、判定、假後端、錢包、免費遊戲狀態、邏輯測試全綠。不做畫面。
- **步驟 1.5**：數值調整。依模擬結果微調數值（可調：符號權重、賠付表、星幣金額與權重、進度門檻 4–6、倍率上限 5–10、免費次數 8/12/15 上下各 2），機制不改。目標（兩個種子各 10 萬局基本局，免費派彩計入分子、分母只計基本局下注）：總 RTP 88–102%、基本局 RTP 55–75%、免費觸發率 1.8–2.8%、任意中獎率 30–45%、平均每次免費遊戲總贏 6–14 倍總下注。最終數值寫回本規格與 README。
- **步驟 2（已由步驟 2.5 取代）**：原「程式生成靜態 UI」方向作廢。
- **步驟 2.5**：全 prefab + PNG 靜態畫面（取代步驟 2；分工：opencode 產生 prefab／scene／.meta 序列化檔，使用者只預覽驗證）。
  - 前半：PNG 素材（`assets/textures/slot53/`，含 `ATTRIBUTION.md` 與 `tools/generate-assets.mjs`）、腳本改 `@property` 參照（移除程式生成靜態 UI、SymbolLibrary、ReelView 動態實例化 Symbol prefab）、`docs/EDITOR-ASSEMBLY.md` 節點規格依據。
  - 後半（opencode 執行）：以編輯器現有 `Slot53.scene` 與 `.meta` 為範本確認 3.8.8 序列化格式，產生 5 個 prefab（`assets/prefabs/slot53/*.prefab`）、主場景 `assets/scenes/Slot53.scene`、對應 `.meta`（沿用既有 UUID，補齊 PNG sprite-frame 與 9-slice border），並以 `tools/verify-refs.mjs` 驗證所有 UUID／`__id__` 參照、@property 指派、節點階層與隱藏狀態。
  - 驗證：使用者在 Cocos Creator 開啟 `Slot53.scene` 預覽，確認 Console 無錯誤、主畫面／符號／下注切換／開關保存／說明彈窗正常。
  - 範圍：只做靜態畫面與既有 UI 互動（下注切換、開關保存、說明彈窗），不串假後端、不做轉輪演出。
- **步驟 2.6**：修跑版＋文字清晰化＋字型＋DC 最佳化。符號名稱寬度上限＋SHRINK、全 Label scale 0.5 與尺寸/字級加倍、CacheMode CHAR、Noto Sans TC OFL 子集 Regular/Bold TTF、全部 Sprite/Label 掛 Sorting2D 分層、Auto Atlas `.pac`（符號與 UI，背景獨立）；改 `tools/build-slot53-assets.mjs` 重新產生 prefab/scene、`tools/verify-refs.mjs` 同步新增檢查；使用者預覽確認畫面、說明彈窗、Console 與 Stats DC。
- **步驟 3**：符號無文字化、串假後端、轉輪與贏分演出、免費遊戲功能流程（下注、轉動、停輪、贏分輪播、星幣收集、BIG/MEGA WIN、免費遊戲自動連續轉動／再觸發／倍率升級／結算、加速、快速停輪、餘額不足提示）。
- **步驟 3.1**：符號圖示重新產生（透明底無框、無名牌／無文字、圖形置中填滿；MONEY 金額文字描邊）；輪帶停輪位置映射抽成純邏輯 `reelStrip.ts` 並加測試，停輪後不再替換可見符號；高亮框移到 Mask 外 `Effects` 特效層（期待框、星幣飛行同層處理）。
- **步驟 3.2**：修正符號圖示拉伸（SpriteFrame trim 後非正方形 rect 被 Icon 150×150 固定尺寸拉伸）；11 張符號 meta 關閉 trim 並保留完整 raw 256×256 正方形，Icon `_isTrimmedMode=false`；verify-refs 檢查 meta trim 設定與所有符號 Sprite 顯示長寬比。
- **步驟 3.3**：對照 `sample/` 寫法修正流程缺陷：快速停輪旗標未清除導致報獎演出被瞬間跳過；五欄起轉錯開、期待依盤面前綴逐欄判定（原僅檢查前兩欄，強制情境永遠不亮）；物件池重用時清除舊符號高亮縮放殘留、轉動中 MONEY 不顯示假金額；`ReelView.onDestroy` 收尾停輪 Promise 與期待 tween；狀態機重複轉移防護；`findAnticipationTriggerCol`、`planSpinStart` 補測試。
- **步驟 3.3（預覽崩潰修正）**：`ReelView.ts` 漏 import `createStripState` 造成預覽 `ReferenceError: createStripState is not defined`；已補齊 `reelStrip` 全部 import，並以 tsc 型別檢查掃全專案，清掉未使用的 `effectLayer` 與測試未用 import，加入 `tsconfig.typecheck.json`＋`npm run typecheck`（取代只做語法解析的舊檢查），之後每步驗證須附 `npm test`、`npm run typecheck`、`verify-refs`。
- **步驟 3.3（實測修正）**：(1) 連線高亮糊在一起：根因是 `Highlight_*` 建立時先指派 `spriteFrame` 才設 `sizeMode = CUSTOM`，Sprite 預設 TRIMMED 把 UITransform 改成 trim 後 232×232，框約 1.5 格大並壓到鄰格；改為先 CUSTOM 再指派並以 174×174 置中對齊格子，逐線輪播用 `focusCells` 只亮該線、其餘符號壓暗，輪播完才全亮；線贏分文字移到盤面下方間隙並提高排序。(2) 按開始盤面跳變：`ReelView.startSpin` 不再重置輪帶／替換可見符號，改用 `planSpinStart` 保留目前可見 3 格直接捲動、緩衝槽由頂部捲入，停輪後仍與後端 grid 一致；`reelStrip` 測試擴充「起轉前後可見符號不變」。`sample/` 加入 `.gitignore` 不進版控。
- **步驟 3.4**：加速方式對齊 sample：改三段（一般／快／急速），按鈕轉動中可按但每轉開始鎖定（免費遊戲逐局鎖定）；參數集中 `common/speedTiers.ts`（移除 `Slot53App.ms()` 各處減半），起停錯開快／急速歸零、最短轉動與停輪動畫依 sample 比例、其餘演出／等待依三段表縮短不跳過、免費局間隔對齊 fgDelay 500／300／150；ControlBar 標籤與儲存改三段（舊存值 0／1 自動對應一般／快）。
- **步驟 3.5**：重做中獎高亮：採用無框呈現（中獎符號原亮度＋1.04 原地脈動，其餘符號乘色壓暗；逐線與全亮階段皆壓暗非中獎），移除 `Highlight_*` 矩形框與 `highlightFrame` 參照；期待框內縮為 142×450 並改透明度脈動，不超出欄位、不與鄰欄重疊；同步 builder／verify-refs／文件。
- **步驟 3.6**：符號圖示辨識度重做：11 種符號各自獨立輪廓（金磚堆／切角銀錠／銅管束等，不靠顏色區分，壓暗、縮小可辨）；`generate-assets.mjs` 重產 11 張透明底、無框 PNG，`build-atlas.mjs` 更新圖集，`symbol-icons-manifest.json` 更新 sha256；`HelpOverlay` 賠付表每列加同一批 SpriteFrame 的符號小圖示並將名稱對齊圖示右側。
- **步驟 3.7**：只重做銅礦圖示：改為三根斜放銅管束（暗描邊圓管＋上側反光條＋管口接環＋圓形截面銅環與深色管孔），與金磚堆／銀錠輪廓明顯不同；維持透明底無框、trim 關閉、暗描邊與壓暗可辨；重跑 `generate-assets.mjs`／`build-atlas.mjs` 更新 PNG、manifest sha256 與圖集。
- **步驟 3.8**：銅礦再改為礦石塊：不規則多邊形深灰岩體（多切面、暗描邊、非全黑）、表面明亮銅橙礦脈折線（暗底描邊＋亮銅反光）與 5 顆不規則銅色礦粒鑲嵌；輪廓與金磚堆／銀錠／水晶尖簇明顯不同，壓暗仍看得見形狀與礦脈；只改銅礦，重跑 `generate-assets.mjs`／`build-atlas.mjs` 更新 PNG、manifest sha256 與圖集，賠付表小圖示自動套用。
- **步驟 3.10**：UI 換皮（扁平單色低飽和風）：深藍底 `#10162E`、面板 `#182040`、邊框 2px `#33406E`、圓角 16、強調金 `#DEB969`；重生 `bg_stars`（純色＋少量小星點）、`panel_*`（扁平面板，`panel_frame` 3px 金色細框）、`button_*`（扁平、開始鈕金底深字、按下／停用只差明暗）、`progress_*`、`highlight_frame`；符號圖示改外部 game-icons（CC BY 3.0，Lorc／Delapouite／Willdabeast，`generate-assets.mjs` 不覆寫 symbols/）；標題位置不變；文字標準不變。星幣修正：移除 AmountBg 底襯與 `amount_bg.png`，MONEY 圖示縮小至 0.78 倍並上移、金額 Label 置於下方格子內（y=-52，不重疊），pool 重用時重設圖示 scale/位置。說明頁修正：動態文字欄寬內縮（左 266／中 276／右 420）、中右欄下方文字手動換行並加大 Label 高度，全部留在面板內、不貼邊、不切字、括號不單獨掉行；中欄 WILD／MONEY 說明段落前與右欄 Scatter 標題左側緊鄰各加 28×28 特殊符號圖示（同 SymbolLibrary SpriteFrame、sizeMode CUSTOM 先設定再指派、Sorting2D 415）。盤面符號辨識：WILD／SCATTER 圖示縮小上移（0.78 倍、y=17），下方加 `SpecialLabel` 文字「WILD」「SCATTER」（Bold 字型、深色描邊、scale 0.5／字級×2／CHAR／Sorting2D 300），其他符號維持無文字；pool 重用時重設圖示位置與標籤開關，不殘留文字。
- **步驟 4**：自動模式＋下注區對稱修正。下注區 －鈕／下注框／＋鈕各 12px 等距、－／＋同尺寸（`verify-refs` 加間距檢查）。自動模式：自動鈕切換（文字自動／停止自動），每局完整演出結束後依 `speedTiers.autoNextSpinGapMs` 短暫間隔自動下一局；免費遊戲期間持續、結束後回基本局繼續；手動停止、餘額不足（停自動＋提示）、開啟說明頁（停自動，轉動中待本局結束後開啟）三種停止條件；自動期間鎖定下注、速度可切換下一局生效；手動開始／快速停輪／跳過演出不變，共用狀態機守衛。急停手感修正（後已由下方「急停立即落位」取代）：曾參考 sample 舊版 STOPPING→END 收尾概念改為短程 `planStop` 收輪；現以最新 sample 的立即落位為準。
- **Debug 面板（步驟 4 追加）**：`?debug=1`／本機預覽顯示 DOM 浮層（可收合）；固定種子、強制情境佇列（4 種情境、顯示／移除／清空）、加點、加速與自動快速切換；狀態即時顯示；開啟面板時 server `debugMode: true`；不改 prefab／scene。
- **急停立即落位（對照 sample 新版）**：急停改採 sample 新版 `snapToFrames` 概念，不再播短程收輪／回彈；`ReelView.snapToResult` 清掉期待框／壓暗／脈動與符號殘留 tween，將全部欄位（含起轉延遲、停輪中、期待鏈中、已停妥）用 `quickStopPlan` 立即對齊 `grid`，並讓 pending 停輪 Promise 立即收尾；`startQuickStop` 先 `AnticipationController.onQuickStop()` 取消接棒與期待狀態，再同步落位；`speedTiers` 移除已無用途的 `quickStopMs`／`quickStopStaggerMs`；最終盤面 3+ SCATTER 仍走既有觸發流程。急停手感補強：`REQUESTING` 期間按急停會呼叫假後端 `hurryDelay()` 立即結束 pending 模擬延遲，結果一到即落位；急停／跳過後加入 300ms 輸入防護（`ACTION_GUARD_MS`），避免連點第二下在回到 IDLE 後誤觸下一轉或重複觸發。
- **Scatter 期待垂直能量通道視覺重做（純 PNG/Sprite）**：廢除矩形框與四角角標（刪除 `anticipation_frame.png` 與 `ReelView.anticipationFrame`、舊徽章零殘留），改以 Mask 外 `Effects` 層 PNG Sprite 顯示垂直能量通道（不使用 Graphics）：`fx_curtain`＋`fx_streak` 半透明青藍光幕（兩側／上下偏亮、中央透深藍）＋順捲動速度紋；`fx_rail_cyan`／`fx_rail_purple` 欄間縫隙雙軌（白亮核心＋青藍外暈、全程直線，第 5 欄右軌不內縮），`fx_comet_cyan`／`fx_comet_purple` 1–2 段彗星拖尾追逐；`fx_port` 上下內緣投射光口取代橫線；`fx_particle_cyan`／`fx_particle_purple` 星塵粒子單欄 ≤12 顆不等速漂移；`fx_arc_line` 細亮引力弧線段繞開 SCATTER 本體連向近側光軌；聚焦欄符號中心微縮 5% 平滑復原；已停 SCATTER 提升至連線之上、光束之下。最末欄強階：雙軌與粒子切換青白＋電紫 PNG、光束更密更快（光幕／光口維持青藍）；`fx_warm_flash` 暖金短暫閃光與淡出、壓暗解除、脈動回 1.0 同步；新增純視覺 `AnticipationFxTimeline`：正常淡出／空檔淡出 ≤ 空檔且連線立刻關閉、集滿閃光同步退場；急停／強制中斷接 `onQuickStop` 入口，0ms `clearImmediate` 立即隱藏全部 FX Sprite、停止所有 tween、壓暗／脈動／微縮硬復原無殘留。邏輯與 `speedTiers` 參數不變。
- **免費遊戲報獎畫面重做（純 PNG Sprite）**：觸發免費遊戲時以 `FreeGameIntro` 宣告卡取代舊觸發橫幅（不改派彩數學、狀態機結果、音效與期待光效）。宣告卡深藍半透明底板＋雙層細金邊＋菱形飾角＋左右漸隱金線（不超出盤面框寬、不侵入右側面板），動態對齊 5×3 盤面框中央（`reelView` 節點世界座標換算）；眉標 FREE GAMES、大標「免費遊戲」暖金粗體、次數數字獨立節點（邏輯 45＝內文 15 的 3 倍，亮白＋暖金外暈，動態讀 `freeGame.remaining`）旁接「次免費旋轉」、「收集星幣升倍率（上限 ×10）」、膠囊「觸發派彩 +N」（只取後端 `scatterWin` 純 SCATTER 派彩，千分位沿用 `formatAmount`，0／缺欄位隱藏，不以 `totalWin` 頂替；報獎期間隱藏盤面下方「本局贏分」但不動其計算，退場恢復，再觸發期間不隱藏）、待機膠囊「點擊畫面／空白鍵開始」。層級：盤面與一般符號 → 暗角（盤面徑向暗角、右側免費遊戲面板較淺、其餘深遮罩）→ 高亮 SCATTER 脈動 ≤1.08（提升至 460）→ 星軌（依實際命中 3/4/5 顆動態生成，中央格不畫線）→ 星盤 → 宣告卡 → 掃光／星塵／飛入金點（最上層，高於右側面板遮罩）；全部資產 PNG：`fg_card_bg`／`fg_card_border`／`fg_capsule` 9-slice，`fg_corner`／`fg_gold_line`／`fg_star_disc`／`fg_vignette`（獨立不進圖集）／`fg_stardust`／`fg_star_trail`／`fg_sweep`／`fg_gold_dot`。節奏：入場 450／300／180ms（下限 180）、退場淡出 300／220／150ms 與金點飛行 450／350／250ms（下限 200）並行，較長者完成才解除並清物件池；待機星盤旋轉與呼吸固定速度；自動模式待機自動關閉沿用既有 `triggerBannerMs`（缺值 1200／900／600ms），手動退場清計時器；金點飛向右側剩餘次數格（節點座標動態計算）抵達觸發暖金脈衝不改面板時機。互動：點擊、空白鍵、跳過鈕與全畫面點擊層共用 `FreeGameIntro.press()` 同幀只觸發一次，擋底部按鈕；跳過鈕（開始鍵）提至遮罩上，退場復原 Sorting2D 層級；ACTION_GUARD 只用於退場交接下一轉。再觸發：輕量橫幅「+N 次免費旋轉」對齊盤面中央，總時長 900／650／450ms 含淡入淡出，期間忽略點擊／空白／跳過，無星軌／金點，結束 ACTION_GUARD。
- **步驟 5**：音效、debug 面板其餘工具、細節打磨（按鈕狀態、錯誤提示、補點）。
- **步驟 6**：模擬複驗（用最終種子重跑並核對目標區間）、Web 建置、README（架構說明、玩法、測試指令、模擬結果、截圖）、公開前檢查。

每步完成回報：做了什麼、改了哪些檔案、測試結果、需要使用者實測的項目。未經確認不跳步合併。

## 完成標準（v1 可公開）

- 能完整玩：下注、轉輪、連線派彩、收集、免費遊戲進出與再觸發、自動、加速、說明、補點。
- 視覺為全 prefab + PNG：`assets/prefabs/slot53/*.prefab`、`assets/scenes/Slot53.scene` 由編輯器組裝完成，素材授權清單齊全。
- 邏輯測試全綠，模擬 RTP 在目標範圍並記錄。
- Web 建置可開啟遊玩，1280×720 與手機橫向不破版。
- README 講清架構（假後端權威、模組切分、測試方式），附截圖。
- 公開前對照邊界清單檢查一次：無公司代號、產品名、API 格式、內部用語與素材。

## 不做（v1 範圍外）

- 買入免費遊戲（留給 5×5）、Jackpot、多幣別、排行榜、帳號系統、真後端串接、Spine 素材、轉輪條生成。
