# 素材來源與授權清單（assets/textures/slot53）

本目錄所有 PNG 皆為**本專案原創、由程式自製**，沒有使用任何第三方／外部授權素材，亦無外部素材授權義務。
產生腳本：`tools/generate-assets.mjs`（可重跑：在 repo 根目錄執行 `node tools/generate-assets.mjs`，會覆寫以下全部檔案）。

> 備註：規格優先採用 CC0 素材；本款 11 種符號與全部 UI 圖檔由腳本以向量圖形自製，確保風格一致與授權單純，故不需另附外部來源。

## 符號圖示（`symbols/`，透明底，256×256）

| 檔案 | 尺寸 | 用途 | 來源 | 授權 |
|---|---|---|---|---|
| `symbols/symbol_planet.png` | 256×256 | 星球 PLANET | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_ship.png` | 256×256 | 採礦船 SHIP | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_rover.png` | 256×256 | 探測車 ROVER | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_drill.png` | 256×256 | 鑽頭 DRILL | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_crystal.png` | 256×256 | 水晶 CRYSTAL | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_gold.png` | 256×256 | 金礦 GOLD | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_silver.png` | 256×256 | 銀礦 SILVER | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_copper.png` | 256×256 | 銅礦 COPPER | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_wild.png` | 256×256 | WILD 核心能源 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_scatter.png` | 256×256 | SCATTER 傳送門 | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `symbols/symbol_money.png` | 256×256 | 星幣 MONEY | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |

## UI 圖檔（`ui/`）

| 檔案 | 尺寸 | 用途 | 來源 | 授權 |
|---|---|---|---|---|
| `ui/bg_stars.png` | 1280×720 | 深色星空背景（固定種子） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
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
| `ui/highlight_frame.png` | 256×256 | 符號高亮框（透明中心、外發光） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/progress_bar_bg.png` | 48×16 | 進度條底（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/progress_fill.png` | 48×16 | 進度條填充（9-slice） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |
| `ui/mask.png` | 64×64 | 彈窗半透明黑遮罩（RGBA 0,0,0,195） | 本專案自製（`tools/generate-assets.mjs`） | 本專案原創 |

## 字型（`assets/fonts/`）

| 檔案 | 大小 | 來源 | 授權 |
|---|---|---|---|
| `NotoSansTC-Regular.ttf` | 275,944 bytes（269.5 KB，子集） | Noto Sans TC（Google Fonts `ofl/notosanstc/NotoSansTC[wght].ttf` 可變字型，以 fontTools 實例化 `wght=400` 後子集化；`tools/build-fonts.mjs` 可重跑） | SIL Open Font License 1.1（OFL），全文見 `docs/licenses/OFL-NotoSansTC.txt` |
| `NotoSansTC-Bold.ttf` | 276,468 bytes（270.0 KB，子集） | 同上，`wght=700` 實例化後子集化 | SIL Open Font License 1.1（OFL），全文見 `docs/licenses/OFL-NotoSansTC.txt` |

- 來源網址：`https://github.com/google/fonts/tree/main/ofl/notosanstc`（`NotoSansTC[wght].ttf` 原始 11,941,968 bytes、`OFL.txt` 4,388 bytes）。
- 子集字元集：`tools/font-charset.txt`（779 個字元：ASCII 可列印字元、中文標點、目前 UI 與規則／文件用字；由 `node tools/build-fonts.mjs` 重新掃描產生）。
- 一般標籤使用 Regular，標題／數值／按鈕等粗體標籤使用 Bold（同家族 Noto Sans TC，不使用 `isBold` 假粗體或描邊模擬）。

## 圖集（Auto Atlas）

- `assets/textures/slot53/symbols/slot53-symbols.pac`：11 張符號圖自動圖集（max 1024×1024、padding 2、MaxRects、不允許旋轉）。
- `assets/textures/slot53/ui/slot53-ui.pac`：14 張 UI 圖自動圖集（不含背景，規格同上）。
- `assets/textures/slot53/ui/bg_stars.png`：`packable=false`，背景大圖獨立不進圖集。
- 9-slice border 保存在各 PNG 的 SpriteFrame userData，Cocos Auto Atlas 打包後沿用。
