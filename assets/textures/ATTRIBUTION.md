# 素材來源與授權清單（assets/textures/ATTRIBUTION.md）

本文件實際位置：`assets/textures/ATTRIBUTION.md`；符號與 UI 圖檔位於 `assets/textures/slot53/`（下表 `symbols/`、`ui/` 相對此目錄）；字型位於 `assets/fonts/`。

- **UI PNG（`ui/`）**：本專案原創、由 `tools/generate-assets.mjs` 程式自製（扁平單色風），可重跑重新產生 `ui/`；不覆寫 `symbols/`。
- **符號圖示（`symbols/`，11 張）**：外部素材，來自 **game-icons.net**，作者 **Lorc／Delapouite／Willdabeast**，授權 **Creative Commons Attribution 3.0 Unported（CC BY 3.0）**（https://creativecommons.org/licenses/by/3.0/）；**已改色（低飽和配色後製）**；逐張原名、作者與頁面網址見下表。`tools/generate-assets.mjs` 不產生也不覆蓋 `symbols/`。
- **程序化音效**：無音檔（`assets/` 下沒有音訊檔）；所有音效由程式即時合成（WebAudio oscillator＋gain envelope），本專案自製，無第三方素材。
- **字型**：Noto Sans TC，SIL Open Font License 1.1（見下方與 `docs/licenses/OFL-NotoSansTC.txt`）。

## 符號圖示（`symbols/`，透明底，256×256；game-icons.net，CC BY 3.0）

| 檔案 | 尺寸 | 用途 | 原名 | 作者 | 來源頁面 | 授權 |
|---|---|---|---|---|---|---|
| `symbols/symbol_planet.png` | 256×256 | 星球 PLANET | ringed-planet | Lorc | https://game-icons.net/1x1/lorc/ringed-planet.html | CC BY 3.0 |
| `symbols/symbol_ship.png` | 256×256 | 採礦船 SHIP | rocket | Lorc | https://game-icons.net/1x1/lorc/rocket.html | CC BY 3.0 |
| `symbols/symbol_rover.png` | 256×256 | 探測車 ROVER | mars-curiosity | Delapouite | https://game-icons.net/1x1/delapouite/mars-curiosity.html | CC BY 3.0 |
| `symbols/symbol_drill.png` | 256×256 | 鑽頭 DRILL | drill | Delapouite | https://game-icons.net/1x1/delapouite/drill.html | CC BY 3.0 |
| `symbols/symbol_crystal.png` | 256×256 | 水晶 CRYSTAL | crystal-growth | Lorc | https://game-icons.net/1x1/lorc/crystal-growth.html | CC BY 3.0 |
| `symbols/symbol_gold.png` | 256×256 | 金礦 GOLD | gold-bar | Willdabeast | https://game-icons.net/1x1/willdabeast/gold-bar.html | CC BY 3.0 |
| `symbols/symbol_silver.png` | 256×256 | 銀礦 SILVER | metal-bar | Lorc | https://game-icons.net/1x1/lorc/metal-bar.html | CC BY 3.0 |
| `symbols/symbol_copper.png` | 256×256 | 銅礦 COPPER | asteroid | Delapouite | https://game-icons.net/1x1/delapouite/asteroid.html | CC BY 3.0 |
| `symbols/symbol_wild.png` | 256×256 | WILD 核心能源 | rainbow-star | Lorc | https://game-icons.net/1x1/lorc/rainbow-star.html | CC BY 3.0 |
| `symbols/symbol_scatter.png` | 256×256 | SCATTER 傳送門 | galaxy | Delapouite | https://game-icons.net/1x1/delapouite/galaxy.html | CC BY 3.0 |
| `symbols/symbol_money.png` | 256×256 | 星幣 MONEY | coins | Delapouite | https://game-icons.net/1x1/delapouite/coins.html | CC BY 3.0 |

- 原名對照：星球 ringed-planet、採礦船 rocket、探測車 mars-curiosity、鑽頭 drill、水晶 crystal-growth、金礦 gold-bar、銀礦 metal-bar、銅礦 asteroid、WILD rainbow-star、SCATTER galaxy、星幣 coins。`drill` 同名多版本（Lorc／Delapouite），已以現圖形狀比對確認為 Delapouite 版本。

## UI 圖檔（`ui/`）

| 檔案 | 尺寸 | 用途 | 來源 | 授權 |
|---|---|---|---|---|
| `ui/bg_stars.png` | 1280×720 | 深藍純色背景＋少量低調小星點 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/panel_panel.png` | 96×96 | 主要面板（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/panel_alt.png` | 96×96 | 次面板／卡片（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/panel_frame.png` | 128×128 | 機台外框（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/panel_overlay.png` | 96×96 | 說明彈窗面板（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_normal.png` | 96×96 | 一般按鈕 normal（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_pressed.png` | 96×96 | 一般按鈕 pressed（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_disabled.png` | 96×96 | 一般按鈕 disabled（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_primary_normal.png` | 96×96 | 主要按鈕 normal（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_primary_pressed.png` | 96×96 | 主要按鈕 pressed（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/button_primary_disabled.png` | 96×96 | 主要按鈕 disabled（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/highlight_frame.png` | 256×256 | 符號高亮框（保留素材；扁平金色細框，目前已改用符號脈動） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/progress_bar_bg.png` | 48×16 | 進度條底（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/progress_fill.png` | 48×16 | 進度條填充（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/mask.png` | 64×64 | 彈窗半透明黑遮罩（RGBA 0,0,0,195） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_curtain.png` | 160×512 | Scatter 期待垂直能量通道光幕（青藍半透明、兩側／上下偏亮） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_warm_flash.png` | 160×512 | Scatter 集滿第 3 顆成功暖金閃光 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_streak.png` | 16×96 | 光幕速度紋 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_rail_cyan.png` | 32×16 | 期待雙軌光束（白亮核心＋青藍外暈） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_rail_purple.png` | 32×16 | 期待雙軌光束強階（青白核心＋電紫外暈） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_arc_line.png` | 32×16 | 引力連線細亮弧線段 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_comet_cyan.png` | 32×128 | 雙軌彗星光束（青藍拖尾） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_comet_purple.png` | 32×128 | 雙軌彗星光束強階（電紫拖尾） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_port.png` | 128×48 | 上下投射光口 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_particle_cyan.png` | 32×32 | 青白星塵粒子 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fx_particle_purple.png` | 32×32 | 青白＋電紫星塵粒子（強階） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_card_bg.png` | 128×128 | 免費遊戲報獎宣告卡底板（9-slice，深藍半透明） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_card_border.png` | 128×128 | 免費遊戲報獎宣告卡雙層細金邊（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_corner.png` | 40×40 | 宣告卡菱形飾角 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_gold_line.png` | 256×8 | 宣告卡左右漸隱金線 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_star_disc.png` | 360×360 | 報獎待機旋轉星盤 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_vignette.png` | 1280×720 | 報獎暗角遮罩（盤面徑向暗角、右側面板較淺；packable=false 獨立） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_stardust.png` | 24×24 | 報獎星塵粒子 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_star_trail.png` | 64×16 | 星軌發光細條（可拉伸） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_sweep.png` | 64×320 | 宣告卡掃光條 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_gold_dot.png` | 32×32 | 飛入右側剩餘次數格金點 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/fg_capsule.png` | 96×48 | 觸發派彩／待機提示膠囊底（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |

## 字型（`assets/fonts/`）

| 檔案 | 大小 | 來源 | 授權 |
|---|---|---|---|
| `NotoSansTC-Regular.ttf` | 355,112 bytes（346.8 KB，子集） | Noto Sans TC（Google Fonts `ofl/notosanstc/NotoSansTC[wght].ttf` 可變字型，以 fontTools 實例化 `wght=400` 後子集化；`tools/build-fonts.mjs` 可重跑） | SIL Open Font License 1.1（OFL），全文見 `docs/licenses/OFL-NotoSansTC.txt` |
| `NotoSansTC-Bold.ttf` | 355,468 bytes（347.1 KB，子集） | 同上，`wght=700` 實例化後子集化 | SIL Open Font License 1.1（OFL），全文見 `docs/licenses/OFL-NotoSansTC.txt` |

- 來源網址：`https://github.com/google/fonts/tree/main/ofl/notosanstc`（`NotoSansTC[wght].ttf` 原始 11,941,968 bytes、`OFL.txt` 4,388 bytes）。
- 子集字元集：`tools/font-charset.txt`（1,022 個不重複字元：ASCII 可列印字元、中文標點、目前 UI 與規則／文件用字；由 `node tools/build-fonts.mjs` 重新掃描產生）。
- 一般標籤使用 Regular，標題／數值／按鈕等粗體標籤使用 Bold（同家族 Noto Sans TC，不使用 `isBold` 假粗體或描邊模擬）。

## 圖集（Auto Atlas）

- `assets/textures/slot53/slot53-all.pac`：單一自動圖集（max 2048×2048、padding 2、MaxRects、不允許旋轉、filterUnused true；遞迴收納 `symbols/` 與 `ui/`）。建置實測 **1 頁**（698×1938，45 個 frame：11 張符號＋34 張 UI）。
- `symbols/` 11 張符號與 `ui/` 34 張 UI 圖皆已進圖集（未使用的 `ui/highlight_frame.png` 不進建置圖集）。
- `assets/textures/slot53/ui/bg_stars.png`、`fg_vignette.png`：`packable=false`，背景／暗角大圖獨立不進圖集。
- 被合圖的 45 張原始 PNG 仍留在建置 bundle（Cocos 3.8.8 對 prefab／scene 靜態引用採保守全量匯出；`.pac.meta` 的 `removeTextureInBundle`／`removeImageInBundle`／`removeSpriteAtlasInBundle` 皆為 true），執行期只載入圖集頁與兩張獨立大圖。
- 9-slice border 保存在各 PNG 的 SpriteFrame userData，Cocos Auto Atlas 打包後沿用。
