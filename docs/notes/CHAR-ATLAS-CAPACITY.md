# Label CHAR 模式字元圖集容量調查與調整（步驟 2.6 預覽修復）

## 現象與數值確認

- 預覽時 Console 出現 `The font size is too big to be fitted into texture atlas`（引擎錯誤碼 12100）與 `Can't find letter definition`，下方控制列按鈕文字消失。
- 檢查 `ControlBar.prefab` / `Slot53.scene` 內 Label：fontSize 都是規格邏輯值的 **2 倍**（不是 4 倍），scale 0.5、fontSize/lineHeight/UITransform 尺寸加倍皆正確，與 `TopBar` 規則一致。
- 產生器 `tools/build-slot53-assets.mjs` 把加倍集中到 `toClaritySize()` 單一入口，並限制邏輯字級 ≤30、行高 ≤38（輸出 ≤60／≤76）；重新產生 prefab/scene 後數值正確。

## 引擎查證（Cocos 引擎原始碼，`cocos-engine-custom`）

| 項目 | 實際值 | 依據 |
|---|---|---|
| Stock 引擎 Label CHAR 圖集 | **單一固定 `LetterAtlas(1024, 1024)`**，所有 CHAR Label 共用 | `cocos/2d/assembler/label/letter-font.ts` L30–31、L34–43 |
| 本專案採用的自訂引擎 | **`LetterAtlas(2048, 2048)`**（只改 `letter-font.ts` L30–31 兩行） | 同上，見下方 diff |
| 錯誤 12100 觸發條件 | 圖集版面 `_nextY > _height`（圖集已滿，不是單一字太大） | `cocos/2d/assembler/label/font-utils.ts` L297–319（`insertLetterTexture`） |
| 圖集包裝方式 | 簡單 shelf packing（列滿換列，無重排） | 同上 L307–340 |
| 字元快取 key | `字元 + fontSize + fontFamily + color`（顏色不同就重存一次字形） | `font-utils.ts` L453–462 `computeHash` |
| 字形實際像素 | `fontSize * view.getScaleX()`；`_getStyleFontScale` 上限 `_maxFontSize = 100`，小於 100 時 `viewScale*fontSize > 100` 會縮到 100px | `bmfontUtils.ts` L113、`text-processing.ts` L104、L176–187 |
| 動態圖集（DynamicAtlasManager） | `maxAtlasCount = 5`、`textureSize = 2048`、`maxFrameSize = 512`，但**只用於 SpriteFrame 與 Label `cacheMode = BITMAP`**；CHAR 模式不經過 dynamicAtlasManager | `cocos/2d/utils/dynamic-atlas/atlas-manager.ts` L51–56；`ttfUtils.ts` L209–214 `_calDynamicAtlas` 要求 `CacheMode.BITMAP` |
| 專案設定可調開關 | **沒有**。`letter-font.ts` 的圖集尺寸是模組常數，不是 engine.json / macro / project 設定 | 全引擎搜尋 `LetterAtlas` 僅此一處建構（另一處為 BMFont 64×64） |

### 為何 1024 會溢出（viewScale 2.5 估算）

- 字形實際像素 = `fontSize × view.getScaleX()`（上限 100px）。設計解析度 1280×720 下，預覽視窗／Windows 縮放常讓 `view.getScaleX()` 到 2.25–2.5。
- 以 `viewScale = 2.5`、唯一 `(字元, fontSize, 字型, 顏色)` 快取項目、shelf packing 估算（含主畫面動態數字、開關文字、11 種符號名稱/金額、HelpOverlay 動態標籤）：
  - 調整前：主畫面 211 項，1024² 只放得下 114 項（第 115 項起 12100）；控制列在渲染順序最後，所以剛好是它缺字。
  - 調整前主畫面 + HelpOverlay：541 項，1024² 放 114 項、2048² 高度 1976/2048（幾乎滿）。
  - 調整後（見下方統一）：主畫面 203 項、主畫面 + HelpOverlay 421 項；2048² 高度分別 840/2048、1715/2048。

## 已採用調整

### 1. 自訂引擎：CHAR 圖集 1024 → 2048

修改位置：`<cocos-install>\cocos\2d\assembler\label\letter-font.ts` L30–31（只改這兩行，不動其他引擎邏輯）：

```diff
-const _atlasWidth = 1024;
-const _atlasHeight = 1024;
+const _atlasWidth = 2048;
+const _atlasHeight = 2048;
```

- 2048×2048 面積為原本 4 倍（RGBA 約 16 MB），可同時容納主畫面與 HelpOverlay（viewScale 2.5 估算 1715/2048）。
- 若未來在高 DPI（viewScale ≥3）開啟說明彈窗仍溢出，再考慮提升 4096×4096（約 64 MB）或改多頁輪替（需改 `LetterFont`/`FontAtlas` 取用多張貼圖）。
- 此修改屬於自訂引擎原始碼，不在本 repo 的 commit 範圍；本 repo 不動 `cacheMode`（維持 CHAR），也不以切回 NONE/BITMAP 繞過。

### 2. Repo 側：統一 Label 字級與文字色票（減少快取組合）

`tools/build-slot53-assets.mjs` 與 `assets/scripts/slot53/HelpOverlay.ts` 統一可合併的組合，不改變視覺設計意圖：

- 邏輯字級統一為 **13 / 15 / 16 / 20 / 24 / 30**（原本 11/12/13/14/15/16/18/19/20/22/24/28/30/32）：
  - 30：TopBar Title（32→30）、TopBar 卡片數值（28→30）、HelpOverlay 標題（28→30）、BetMinus/BetPlus/StartButton、Symbol 金額
  - 24：BetPill Value、AutoButton/HelpButton（22→24）
  - 20：面板標題與數值、CloseButton、HelpOverlay 動態欄標題/區段標題（18→20）、SpeedButton/SoundButton（19→20）
  - 16：Symbol NameLabel、HelpOverlay 動態表頭（15→16，顏色改 primary）
  - 15：TopBar/FreeGame 名稱（16→15）、TitleEn（13→15）、ProgressLabel（14→15）、HelpOverlay 動態內文（13/14/16→15）
  - 13：BetInfoCard Note、FreeGamePanel Note（11→13）、HelpOverlay 動態小字說明
- 文字色票統一為 **#F4F7FF / #9FB2DB / #6F82AD / #FFD166 / #4FE09A / #1F1500**：Symbol AmountLabel 的 `#FFE88F` 與 accent 同為金色系，統一為 `#FFD166`。
- 產生器 `createLabelNode()` 會驗證字級與顏色必須落在統一表內；`tools/verify-refs.mjs` 同步檢查全部 Label 與 HelpOverlay 動態標籤。

| 指標（viewScale 2.5） | 調整前 | 調整後 |
|---|---|---|
| 組合種類數（主畫面） | 19 | 11 |
| 組合種類數（主畫面 + HelpOverlay） | 22 | 12 |
| 估算快取項目數（主畫面） | 211 | 203 |
| 估算快取項目數（主畫面 + HelpOverlay） | 541 | 421 |
| 2048² shelf 高度（主畫面） | 943 / 2048 | 840 / 2048 |
| 2048² shelf 高度（主畫面 + HelpOverlay） | 1976 / 2048 | 1715 / 2048 |

（估算方式：唯一 `(字元, fontSize, 字型, 顏色)` 項目、shelf packing、字寬以 CJK 1em／ASCII 0.58em 近似；含動態數字、開關文字、11 種符號名稱/金額與 HelpOverlay 動態內容。）

## 重編自訂引擎並預覽

1. 確認 Cocos Creator 偏好設定 → 引擎管理器 → Cocos Engine 已切到 **Use Custom**，路徑為 `<cocos-install>`（若剛改路徑需重啟編輯器）。
2. 編輯器選單 **開發者 → 編譯引擎**（Developer → Compile Engine），等編譯完成（會在引擎目錄產生 `bin`）。
   - 命令列替代：在 `<cocos-install>` 執行 `npm run build:dev`（或 `npm run build`）。
3. 回到 `assets/scenes/Slot53.scene` 重新 Preview，確認控制列按鈕文字正常、開啟說明彈窗內容正常、Console 無 12100 警告。
