# Label CHAR 模式字元圖集容量調查（步驟 2.6 預覽修復）

## 現象與數值確認

- 預覽時 Console 出現 `The font size is too big to be fitted into texture atlas`（引擎錯誤碼 12100）與 `Can't find letter definition`，下方控制列按鈕文字消失。
- 檢查 `ControlBar.prefab` / `Slot53.scene` 內 Label：fontSize 都是規格邏輯值的 **2 倍**（不是 4 倍），scale 0.5、fontSize/lineHeight/UITransform 尺寸加倍皆正確，與 `TopBar` 規則一致。詳見報告的對照表。
- 產生器 `tools/build-slot53-assets.mjs` 已把加倍集中到 `toClaritySize()` 單一入口，並限制邏輯字級 ≤32、行高 ≤38（輸出 ≤64／≤76）；重新產生 prefab/scene 後數值不變。

## 引擎查證（Cocos 引擎原始碼，`cocos-engine-custom`）

| 項目 | 實際值 | 依據 |
|---|---|---|
| Label CHAR 模式圖集 | **單一固定 `LetterAtlas(1024, 1024)`**，所有 CHAR Label 共用 | `cocos/2d/assembler/label/letter-font.ts` L30–31、L34–43：`_atlasWidth = 1024`、`_atlasHeight = 1024`、`_shareAtlas = new LetterAtlas(_atlasWidth, _atlasHeight)` |
| 錯誤 12100 觸發條件 | 圖集版面 `_nextY > _height`（圖集已滿，不是單一字太大） | `cocos/2d/assembler/label/font-utils.ts` L297–319（`insertLetterTexture`） |
| 圖集包裝方式 | 簡單 shelf packing（列滿換列，無重排） | 同上 L307–340 |
| 字元快取 key | `字元 + fontSize + fontFamily + color`（顏色不同就重存一次字形） | `font-utils.ts` L453–462 `computeHash` |
| 字形實際像素 | `fontSize * view.getScaleX()`；`_getStyleFontScale` 上限 `_maxFontSize = 100`，小於 100 時 `viewScale*fontSize > 100` 會縮到 100px | `bmfontUtils.ts` L113、`text-processing.ts` L104、L176–187 |
| 動態圖集（DynamicAtlasManager） | `maxAtlasCount = 5`、`textureSize = 2048`、`maxFrameSize = 512`，但**只用於 SpriteFrame 與 Label `cacheMode = BITMAP`**；CHAR 模式不經過 dynamicAtlasManager | `cocos/2d/utils/dynamic-atlas/atlas-manager.ts` L51–56；`ttfUtils.ts` L209–214 `_calDynamicAtlas` 要求 `CacheMode.BITMAP` |
| 專案設定可調開關 | **沒有**。`letter-font.ts` 的 1024 是模組常數，不是 engine.json / macro / project 設定 | 全引擎搜尋 `LetterAtlas` 僅此一處建構（另一處為 BMFont 64×64） |

### 容量估算（重現本次預覽溢出）

- 以主畫面「可見 Label」估算（TopBar 8 + 域內符號名稱/金額 17 + Sidebar 8 + ControlBar 9 等，依 currently active 節點與動態 Symbol 文字計）：
  - 唯一字元快取項目 **123 個**；`view.getScaleX() = 1` 時面積約 19.7 萬 px，插入順序 shelf 高度約 317 px（1024² 足夠）。
  - `view.getScaleX() ≈ 2.25` 時（高 DPI／預覽視窗大）字形實際尺寸被放大，面積約 80.7 萬 px、shelf 高度約 1017 px（臨界）。
  - `view.getScaleX() ≈ 2.5` 時面積約 94 萬 px、shelf 高度約 1102 px → 第 110 個字形開始失敗，正好是最後渲染的 **ControlBar** 按鈕文字；符合使用者看到的症狀（上列／符號／右側正常，控制列缺字）。
- HelpOverlay 動態內容（連線小圖旁文字、賠付表、規則）開啟後還需額外數百個字元快取（多尺寸、多顏色、Bold/Regular），1024² 在任何高 scale 預覽下必然不足。

## 建議調整（需在自訂引擎重編，非 repo 可設定項）

在使用的自訂引擎（`cocos-engine-custom`）修改 `cocos/2d/assembler/label/letter-font.ts` 的圖集尺寸（單一入口，不動 cache mode）：

```diff
-const _atlasWidth = 1024;
-const _atlasHeight = 1024;
+// Label CHAR 字元圖集：原 1024×1024 在 2x 字級 + 高 viewScale 下會溢出（error 12100）
+const _atlasWidth = 2048;
+const _atlasHeight = 2048;
```

- 2048×2048 提供 4 倍面積（約 16 MB RGBA），以估算可覆蓋主畫面與一般 HelpOverlay 內容；若在高 DPI（viewScale ≥2.5）開啟說明彈窗仍溢出，再提升為 4096×4096（約 64 MB）或把 `LetterAtlas` 改為多頁輪替（較大工程，需改 `LetterFont`/`FontAtlas` 取用多張貼圖）。
- 此修改屬於自訂引擎原始碼，不在本 repo 的 commit 範圍；本 repo 不動 `cacheMode`（維持 CHAR），也不以切回 NONE/BITMAP 繞過。
- 在引擎修改並重新編譯前，repo 內的數值已正確，但實際預覽仍會受 1024² 圖集容量限制。
