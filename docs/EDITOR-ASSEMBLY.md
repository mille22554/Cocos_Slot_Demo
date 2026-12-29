# 《星礦工坊》Cocos Creator 3.8.8 節點規格依據（步驟 2.5～2.6）

本文件是 `docs/SPEC-slot53.md` v1.2 步驟 2.5～2.6 的**節點與數值規格依據**，不再是使用者的手動組裝清單。

**步驟 2.6 序列化補充（本文件表格的尺寸／字級為邏輯視覺值，產生器會換算）**：
- 所有 Label：節點 scale = 0.5、fontSize／lineHeight／UITransform 尺寸 = 表格值的 2 倍（位置不變）、`cacheMode = CHAR(2)`、`overflow = SHRINK(2)`；字型檔用 `NotoSansTC-Regular.ttf` 或 `NotoSansTC-Bold.ttf`（粗體標籤：所有按鈕文字、TopBar 標題與數值、卡片/面板標題、FreeGamePanel 數值、HelpOverlay 標題與關閉按鈕、下注資訊數值、Symbol 金額），`isBold = false`、`isSystemFontUsed = false`。HelpOverlay 動態標籤走同一規則。邏輯字級統一為 13／15／16／20／24／30／45（45 僅用於免費遊戲報獎宣告卡次數數字＝內文 15 的 3 倍）、文字色票統一為 `#F4F7FF`／`#9FB2DB`／`#6F82AD`／`#DEB969`（強調金）／`#1F1500`（步驟 3.10 扁平單色風，見 `docs/notes/CHAR-ATLAS-CAPACITY.md`）。
- 全部 Sprite 與 Label 節點加 `cc.Sorting2D`（default layer 0）：背景 0；面板 100、卡片/次面板 110、按鈕底 120、進度條底 130、填充 131；符號 Icon 200、Highlight 260；文字 300；彈窗 Mask 400、Panel 410、關閉按鈕 415、彈窗文字 420、關閉按鈕文字 425（動態連線小圖 Graphics 415）；免費遊戲報獎畫面（純 PNG Sprite）：暗角 450、高亮 SCATTER 460／462、星軌 470、星盤 480、宣告卡 490（飾角金線 491–492、膠囊 493、文字 500）、掃光 515、星塵 525、飛入金點 530、提至遮罩上的跳過鈕 540。
- 圖集：`symbols/slot53-symbols.pac` 與 `ui/slot53-ui.pac`（Auto Atlas，max 1024×1024、padding 2、MaxRects、不旋轉）；`bg_stars.png` packable=false 獨立。
- 步驟 3 符號無文字化：`Symbol.prefab` 移除 `NameLabel`（不再顯示星球／WILD／SCATTER 等名稱），`Icon` 150×150 填滿格子，只保留 `AmountLabel`（MONEY 金額）；說明彈窗賠付表的符號名稱仍保留。
分工：**prefab／scene／.meta 序列化檔已由 opencode 依本文件以 `tools/build-slot53-assets.mjs` 產生**（以編輯器既有 `Slot53.scene` 與 `.meta` 為範本對照 3.8.8 序列化格式），並以 `tools/verify-refs.mjs` 驗證；使用者只需在 Cocos Creator 開啟主場景預覽驗證。下列路徑已存在：

- `assets/prefabs/slot53/Symbol.prefab`
- `assets/prefabs/slot53/TopBar.prefab`
- `assets/prefabs/slot53/ControlBar.prefab`
- `assets/prefabs/slot53/FreeGamePanel.prefab`
- `assets/prefabs/slot53/HelpOverlay.prefab`
- `assets/scenes/Slot53.scene`

> 註：`Slot53.scene` 內 TopBar／ControlBar／FreeGamePanel／HelpOverlay 為與 prefab 相同內容的場景節點（已直接指派 @property、已套用場景位置與隱藏狀態）；`Symbol.prefab` 由 ReelView 執行時以 `symbolPrefab` 動態實例化。各 prefab 檔本身可獨立載入。下方節點表即為產生器與驗證腳本共用的規格。

共通原則：

- 設計解析度 1280×720、橫向；`Slot53App.onLoad()` 會再呼叫 `view.setDesignResolutionSize(1280, 720, ResolutionPolicy.SHOW_ALL)`。
- 座標全部是**相對父節點原點（anchor 0.5, 0.5）的 local 座標**；主場景 Canvas 的 local (0,0) 即畫面中心（x −640～640、y −360～360）。
- 所有 UI 節點的 `Layer` 一律為 `UI_2D`（含 prefab 內子節點）。
- 以下顏色色碼與 `assets/scripts/common/theme.ts` 一致；Label 字型用預設即可。
- 編輯器若目前設計解析度是舊的 960×640，可在 Project → Project Settings → Project Data 暫時設為 1280×720 方便排版；即使不改，執行時 `Slot53App` 也會設成 1280×720。

---

## 1. 素材匯入設定（已寫入各 PNG .meta）

所有 PNG 在 `assets/textures/slot53/`，其 `.meta` 已設為 `sprite-frame` 並寫入下列 9-slice border（沿用既有 UUID，未重發）：

1. PNG Type = `sprite-frame`（2D 用途）。
2. 需要 9-slice 的圖，SpriteFrame Border（Left / Right / Top / Bottom）依下表設定。
3. 使用該圖的 Sprite 元件：
   - 9-slice 圖：`Type = SLICED`、`Size Mode = CUSTOM`，節點尺寸依下表（也就是實際顯示尺寸）。
   - 非 9-slice 圖：`Type = SIMPLE`、`Size Mode = CUSTOM`，節點尺寸依下表。

### 9-slice Border 一覽

| 檔案（`assets/textures/slot53/ui/`） | 原始尺寸 | Border（L / R / T / B） | Sprite Type |
|---|---|---|---|
| `panel_panel.png` | 96×96 | 28 / 28 / 28 / 28 | SLICED |
| `panel_alt.png` | 96×96 | 28 / 28 / 28 / 28 | SLICED |
| `panel_frame.png` | 128×128 | 44 / 44 / 44 / 44 | SLICED |
| `panel_overlay.png` | 96×96 | 32 / 32 / 32 / 32 | SLICED |
| `button_normal.png` | 96×96 | 24 / 24 / 24 / 24 | SLICED |
| `button_pressed.png` | 96×96 | 24 / 24 / 24 / 24 | SLICED |
| `button_disabled.png` | 96×96 | 24 / 24 / 24 / 24 | SLICED |
| `button_primary_normal.png` | 96×96 | 28 / 28 / 28 / 28 | SLICED |
| `button_primary_pressed.png` | 96×96 | 28 / 28 / 28 / 28 | SLICED |
| `button_primary_disabled.png` | 96×96 | 28 / 28 / 28 / 28 | SLICED |
| `progress_bar_bg.png` | 48×16 | 8 / 8 / 8 / 8 | SLICED |
| `progress_fill.png` | 48×16 | 8 / 8 / 8 / 8 | SLICED |
| `highlight_frame.png` | 256×256 | 不需 border | SIMPLE（步驟 3.5 後保留素材、中獎改無框未使用） |
| `bg_stars.png` | 1280×720 | 不需 border | SIMPLE |
| `mask.png` | 64×64 | 不需 border | SIMPLE |
| `symbols/symbol_*.png`（11 張） | 256×256 | 不需 border | SIMPLE |

> 符號 PNG 只有 Symbol prefab 的 `Icon`（SIMPLE、CUSTOM 150×150）會直接參照；其他由 `SymbolLibrary` 於執行時指派 SpriteFrame。

---

## 2. Prefab：`Symbol.prefab` → `assets/prefabs/slot53/Symbol.prefab`

根節點 **`Symbol`**：UITransform 150×150、anchor (0.5, 0.5)、position (0, 0)、Layer `UI_2D`；元件 **`SymbolView`**。

節點階層（由上到下即子節點順序）：

| 節點 | 父節點 | 元件 | 尺寸 / 錨點 | 相對位置 | PNG / 文字 / 屬性 |
|---|---|---|---|---|---|
| `Symbol`（根） | — | `SymbolView` | 150×150 / (0.5,0.5) | (0,0) | 見下方 @property |
| `Icon` | `Symbol` | `Sprite` | 150×150 / (0.5,0.5) | (0,0) | SpriteFrame 暫放 `symbol_planet.png`（透明底、無名牌／無文字、圖形置中填滿）；Type SIMPLE、Size Mode CUSTOM、`_isTrimmedMode=false`（不套 trim rect）；11 張符號 PNG meta 皆 `trimType=none`、保留完整 raw 256×256 正方形 |
| `AmountLabel` | `Symbol` | `Label` | 120×34 / (0.5,0.5) | (0,-52) | 文字 `0`（佔位）；字級 30、Line Height 34、顏色 `#DEB969`、水平 CENTER、垂直 CENTER、Overflow SHRINK、Wrap 關、粗體、**文字描邊 `#050818` 寬 4**；Active 保持勾選（程式會依是否 MONEY 開關） |
| `SpecialLabel` | `Symbol` | `Label` | 120×22 / (0.5,0.5) | (0,-52) | 文字 `WILD`（佔位，程式依符號改 `WILD`／`SCATTER`）；字級 15、Line Height 20、顏色 `#F4F7FF`、水平 CENTER、垂直 CENTER、Overflow SHRINK、Wrap 關、粗體、**文字描邊 `#050818` 寬 4**；Active 保持勾選（程式會依是否 WILD／SCATTER 開關，其他符號無文字） |

> 步驟 3.1：`Symbol.prefab` 不再有 `NameLabel` 與 `Highlight`。步驟 3.5：中獎改無框呈現（中獎符號原亮度＋輕微放大脈動，其餘符號乘色壓暗），`ReelView` 不再建立矩形高亮框或參照 `highlight_frame.png`；Scatter 期待改為 Mask 外 `Effects` 特效層的垂直能量通道（純 PNG Sprite、無 Graphics、無矩形框／角標／徽章）：光幕＋速度紋(195/196)→符號(200)→引力連線(208)→已停SCATTER(220)→雙軌光束(270)／彗星(271)／投射光口(272)／粒子(274)→暖金閃光(276)，收在 782×466 盤面內緣；空檔只熄光效且連線不指舊欄，急停 0ms 硬復原。步驟 3.10 修正：移除 `AmountBg` 底襯與 `amount_bg.png`；`SymbolView.setSymbol` 每次重設圖示 scale／位置（MONEY／WILD／SCATTER 圖示 0.78 倍、y=17 上移，其餘符號 1.0 倍置中，pool 重用不殘留），MONEY 金額 Label 與 WILD／SCATTER 文字標籤在圖示下方（y=-52）格子內，不與圖示重疊；`SpecialLabel` 只對 WILD／SCATTER 顯示，其他符號維持無文字。

`Symbol` 根節點的 `SymbolView` @property 指派：

| @property | 指派對象 |
|---|---|
| `icon` | `Icon`（Sprite） |
| `amountLabel` | `AmountLabel`（Label） |
| `specialLabel` | `SpecialLabel`（Label） |

完成後把根節點 `Symbol` 拖到 `assets/prefabs/slot53/` 產生 `Symbol.prefab`。

---

## 3. Prefab：`TopBar.prefab` → `assets/prefabs/slot53/TopBar.prefab`

根節點 **`TopBar`**：UITransform 1280×76、anchor (0.5, 0.5)、position (0, 0)；元件 **`TopBar`**。

| 節點 | 父節點 | 元件 | 尺寸 | 相對位置 | PNG / 文字 / 屬性 |
|---|---|---|---|---|---|
| `TopBar`（根） | — | `TopBar` | 1280×76 | (0,0) | 見 @property |
| `Bg` | `TopBar` | `Sprite` | 1256×76 | (0,0) | `panel_panel.png`；SLICED、CUSTOM |
| `Title` | `TopBar` | `Label` | 230×40 | (-500, 10) | `星礦工坊`；字級 30、Line Height 38、顏色 `#F4F7FF`、CENTER/CENTER、Overflow SHRINK；與 TitleEn 依 TopBar 高 76 整組垂直置中（間距 2、上下邊距各 8） |
| `TitleEn` | `TopBar` | `Label` | 230×18 | (-500, -21) | `Star Ore Workshop`；字級 15、Line Height 16、顏色 `#9FB2DB`、CENTER/CENTER、SHRINK；與 Title 同組垂直置中 |
| `BalanceCard` | `TopBar` | `Sprite` | 280×58 | (-215, 0) | `panel_alt.png`；SLICED、CUSTOM |
| `BalanceCard/Name` | `BalanceCard` | `Label` | 100×24 | (-80, 0) | `餘額`；字級 15、Line Height 20、顏色 `#9FB2DB`、LEFT/CENTER、SHRINK |
| `BalanceCard/Value` | `BalanceCard` | `Label` | 160×36 | (48, 0) | `100,000`；字級 30、Line Height 34、顏色 `#F4F7FF`、RIGHT/CENTER、SHRINK |
| `BetCard` | `TopBar` | `Sprite` | 280×58 | (85, 0) | `panel_alt.png`；SLICED、CUSTOM |
| `BetCard/Name` | `BetCard` | `Label` | 100×24 | (-80, 0) | `下注`；其餘同 BalanceCard/Name |
| `BetCard/Value` | `BetCard` | `Label` | 160×36 | (48, 0) | `50`；其餘同 BalanceCard/Value |
| `WinCard` | `TopBar` | `Sprite` | 280×58 | (385, 0) | `panel_alt.png`；SLICED、CUSTOM |
| `WinCard/Name` | `WinCard` | `Label` | 100×24 | (-80, 0) | `贏分`；其餘同 BalanceCard/Name |
| `WinCard/Value` | `WinCard` | `Label` | 160×36 | (48, 0) | `0`；其餘同 BalanceCard/Value |

`TopBar` 根節點 @property 指派：

| @property | 指派對象 |
|---|---|
| `balanceLabel` | `BalanceCard/Value`（Label） |
| `betLabel` | `BetCard/Value`（Label） |
| `winLabel` | `WinCard/Value`（Label） |

完成後拖到 `assets/prefabs/slot53/` 產生 `TopBar.prefab`。

---

## 4. Prefab：`ControlBar.prefab` → `assets/prefabs/slot53/ControlBar.prefab`

根節點 **`ControlBar`**：UITransform 1280×104、anchor (0.5, 0.5)、position (0, 0)；元件 **`ControlBar`**。

### 按鈕共通設定（每顆按鈕節點都一樣）

- 節點本身掛 `Sprite`（Type SLICED、Size Mode CUSTOM、初始 SpriteFrame = normal 圖）與 `Button`。
- `Button` 設定：**Target = 自身節點**、**Transition = SPRITE**、**Normal Sprite / Pressed Sprite / Disabled Sprite** 依下表指派、Duration 0.1、Interactable 勾選、**Click Events 留空**（事件由 ControlBar 程式綁定）。
- 每顆按鈕有一個子節點 `Label`（UITransform 依下表、anchor 0.5、position (0,0)、Label CENTER/CENTER、Overflow SHRINK、Wrap 關）。

### 節點表

| 節點 | 父節點 | 元件 | 尺寸 | 相對位置 | PNG / 文字 / 屬性 |
|---|---|---|---|---|---|
| `ControlBar`（根） | — | `ControlBar` | 1280×104 | (0,0) | 見 @property |
| `Bg` | `ControlBar` | `Sprite` | 1256×104 | (0,0) | `panel_panel.png`；SLICED、CUSTOM |
| `BetMinus` | `ControlBar` | `Sprite` + `Button` | 64×64 | (-467, 0) | 按鈕圖組：`button_normal` / `button_pressed` / `button_disabled`；與 BetPill 間距 12px |
| `BetMinus/Label` | `BetMinus` | `Label` | 52×52 | (0,0) | `-`；字級 30、Line Height 34、顏色 `#F4F7FF` |
| `BetPill` | `ControlBar` | `Sprite` | 118×64 | (-364, 0) | `panel_alt.png`；SLICED、CUSTOM |
| `BetPill/Caption` | `BetPill` | `Label` | 100×16 | (0, 16) | `下注`；字級 15、Line Height 16、顏色 `#9FB2DB`、CENTER |
| `BetPill/Value` | `BetPill` | `Label` | 106×28 | (0, -8) | `50`；字級 24、Line Height 28、顏色 `#F4F7FF`、CENTER |
| `BetPlus` | `ControlBar` | `Sprite` + `Button` | 64×64 | (-261, 0) | 按鈕圖組一般；見上；與 BetPill 間距 12px、－／＋同尺寸 |
| `BetPlus/Label` | `BetPlus` | `Label` | 52×52 | (0,0) | `+`；字級 30、顏色 `#F4F7FF` |
| `StartButton` | `ControlBar` | `Sprite` + `Button` | 190×66 | (-122, 0) | 按鈕圖組 primary：`button_primary_normal` / `button_primary_pressed` / `button_primary_disabled`（Border 28） |
| `StartButton/Label` | `StartButton` | `Label` | 170×56 | (0,0) | `開始`；字級 30、Line Height 34、顏色 `#1F1500` |
| `AutoButton` | `ControlBar` | `Sprite` + `Button` | 100×64 | (47, 0) | 按鈕圖組一般 |
| `AutoButton/Label` | `AutoButton` | `Label` | 88×52 | (0,0) | `自動`（執行時自動模式開啟改為 `停止自動`）；字級 24、Line Height 26、顏色 `#F4F7FF` |
| `SpeedButton` | `ControlBar` | `Sprite` + `Button` | 126×64 | (174, 0) | 按鈕圖組一般 |
| `SpeedButton/Label` | `SpeedButton` | `Label` | 114×52 | (0,0) | `加速：一般`；字級 20、Line Height 24、顏色 `#9FB2DB` |
| `SoundButton` | `ControlBar` | `Sprite` + `Button` | 126×64 | (314, 0) | 按鈕圖組一般 |
| `SoundButton/Label` | `SoundButton` | `Label` | 114×52 | (0,0) | `音效：開`；字級 20、Line Height 24、顏色 `#4FE09A` |
| `HelpButton` | `ControlBar` | `Sprite` + `Button` | 96×64 | (439, 0) | 按鈕圖組一般 |
| `HelpButton/Label` | `HelpButton` | `Label` | 84×52 | (0,0) | `說明`；字級 24、Line Height 26、顏色 `#F4F7FF` |

`ControlBar` 根節點 @property 指派：

| @property | 指派對象 |
|---|---|
| `betMinusButton` | `BetMinus`（Button） |
| `betPlusButton` | `BetPlus`（Button） |
| `startButton` | `StartButton`（Button） |
| `autoButton` | `AutoButton`（Button） |
| `speedButton` | `SpeedButton`（Button） |
| `soundButton` | `SoundButton`（Button） |
| `helpButton` | `HelpButton`（Button） |
| `betValueLabel` | `BetPill/Value`（Label） |
| `speedLabel` | `SpeedButton/Label`（Label） |
| `soundLabel` | `SoundButton/Label`（Label） |
| `startLabel` | `StartButton/Label`（Label；轉動中改「停止」、演出中改「跳過」） |
| `autoLabel` | `AutoButton/Label`（Label；自動／停止自動切換） |

完成後拖到 `assets/prefabs/slot53/` 產生 `ControlBar.prefab`。

---

## 5. Prefab：`FreeGamePanel.prefab` → `assets/prefabs/slot53/FreeGamePanel.prefab`

根節點 **`FreeGamePanel`**：UITransform 260×244、anchor (0.5, 0.5)、position (0, 0)；元件 **`FreeGamePanel`**。prefab 內根節點 Active 保持勾選方便編輯（主場景實例會取消勾選，程式也會在 `setInfo(null)` 時隱藏）。

| 節點 | 父節點 | 元件 | 尺寸 | 相對位置 | PNG / 文字 / 屬性 |
|---|---|---|---|---|---|
| `FreeGamePanel`（根） | — | `FreeGamePanel` | 260×244 | (0,0) | 見 @property |
| `Bg` | `FreeGamePanel` | `Sprite` | 260×244 | (0,0) | `panel_alt.png`；SLICED、CUSTOM |
| `Title` | `FreeGamePanel` | `Label` | 224×28 | (0, 96) | `免費遊戲`；字級 20、Line Height 26、顏色 `#FFD166`、LEFT/CENTER、SHRINK |
| `RemainingName` | `FreeGamePanel` | `Label` | 120×24 | (-56, 56) | `剩餘次數`；字級 15、Line Height 20、顏色 `#9FB2DB`、LEFT/CENTER |
| `RemainingValue` | `FreeGamePanel` | `Label` | 90×26 | (70, 56) | `0`；字級 20、Line Height 24、顏色 `#F4F7FF`、RIGHT/CENTER |
| `MultiplierName` | `FreeGamePanel` | `Label` | 120×24 | (-56, 22) | `倍率`；同 RemainingName 樣式 |
| `MultiplierValue` | `FreeGamePanel` | `Label` | 90×26 | (70, 22) | `×1`；同 RemainingValue 樣式 |
| `TotalWinName` | `FreeGamePanel` | `Label` | 120×24 | (-56, -12) | `累積贏分`；同 RemainingName 樣式 |
| `TotalWinValue` | `FreeGamePanel` | `Label` | 90×26 | (70, -12) | `0`；同 RemainingValue 樣式 |
| `ProgressLabel` | `FreeGamePanel` | `Label` | 224×20 | (0, -46) | `收集進度 0 / 6`；字級 15、Line Height 18、顏色 `#9FB2DB`、LEFT/CENTER |
| `ProgressBar` | `FreeGamePanel` | `Sprite` | 196×16 | (0, -70) | `progress_bar_bg.png`；SLICED、CUSTOM |
| `ProgressBar/ProgressFill` | `ProgressBar` | `Sprite` | 196×16，**anchor (0, 0.5)** | (-98, 0) | `progress_fill.png`；SLICED、CUSTOM；**Active 取消勾選** |
| `Note` | `FreeGamePanel` | `Label` | 224×36 | (0, -100) | `每收集 1 個星幣進度 +1，滿 6 升倍率（上限 ×10）`；字級 13、Line Height 17、顏色 `#6F82AD`、LEFT/CENTER、Wrap 勾選、SHRINK |

> `ProgressFill` 的 anchor 必須是 **(0, 0.5)**、position **(-98, 0)**，程式會用它從左往右調整寬度（基準寬 196）。

`FreeGamePanel` 根節點 @property 指派：

| @property | 指派對象 |
|---|---|
| `remainingLabel` | `RemainingValue`（Label） |
| `multiplierLabel` | `MultiplierValue`（Label） |
| `totalWinLabel` | `TotalWinValue`（Label） |
| `progressLabel` | `ProgressLabel`（Label） |
| `progressFill` | `ProgressBar/ProgressFill`（Node） |

完成後拖到 `assets/prefabs/slot53/` 產生 `FreeGamePanel.prefab`。

---

## 6. Prefab：`HelpOverlay.prefab` → `assets/prefabs/slot53/HelpOverlay.prefab`

根節點 **`HelpOverlay`**：UITransform 1280×720、anchor (0.5, 0.5)、position (0, 0)；元件 **`BlockInputEvents`** + **`HelpOverlay`**。prefab 內根節點 Active 保持勾選方便編輯（主場景實例取消勾選，程式 `setup()` 也會隱藏）。

框架與標題由 prefab 節點提供；`LineContent` / `PaytableContent` / `RulesContent` 三個容器保持**空節點**（UITransform anchor 皆為 (0.5, 0.5)），內容（連線小圖、賠付表、規則文字）由 `HelpOverlay` 執行時依 `slot53Config.ts` 動態生成，座標已對齊以下容器尺寸。步驟 3.6 起賠付表 8 個一般符號列左側各有 22×22 符號小圖示（`SymbolIcon`，向 Canvas 的 `SymbolLibrary.getFrame(symbol)` 取與盤面同一批 SpriteFrame，SIMPLE／CUSTOM／Sorting2D 415），名稱文字往右對齊圖示。步驟 3.10 修正：動態文字欄寬內縮（左欄 266、中欄 276、右欄 420），中／右欄下方說明改手動換行並加大 Label 高度，括號與內容不拆行，全部留在面板內且不貼邊。另於中欄 WILD／MONEY 說明段落前與右欄 Scatter 段落標題左側緊鄰各加 28×28 特殊符號圖示（向 SymbolLibrary 取同一批 SpriteFrame，SIMPLE／CUSTOM 先設定再指派、Sorting2D 415）。

| 節點 | 父節點 | 元件 | 尺寸 | 相對位置 | PNG / 文字 / 屬性 |
|---|---|---|---|---|---|
| `HelpOverlay`（根） | — | `BlockInputEvents` + `HelpOverlay` | 1280×720 | (0,0) | 見 @property |
| `Mask` | `HelpOverlay` | `Sprite` | 1280×720 | (0,0) | `mask.png`；SIMPLE、CUSTOM、顏色白色（PNG 本身已是半透明黑） |
| `Panel` | `HelpOverlay` | `Sprite` | 1120×640 | (0,0) | `panel_overlay.png`；SLICED、CUSTOM |
| `Panel/Title` | `Panel` | `Label` | 400×38 | (0, 288) | `玩法說明`；字級 30、Line Height 34、顏色 `#F4F7FF`、CENTER/CENTER、SHRINK |
| `Panel/LineContent` | `Panel` | （空 Node） | 290×360 | (-405, 85) | 連線小圖動態內容容器 |
| `Panel/PaytableContent` | `Panel` | （空 Node） | 300×500 | (-80, 55) | 賠付表動態內容容器 |
| `Panel/RulesContent` | `Panel` | （空 Node） | 440×550 | (322, 0) | 規則文字動態內容容器 |
| `Panel/CloseButton` | `Panel` | `Sprite` + `Button` | 110×42 | (486, -284) | 按鈕圖組一般（`button_normal` / `button_pressed` / `button_disabled`、SLICED、Button Transition SPRITE、Target=自己、Click Events 留空） |
| `Panel/CloseButton/Label` | `Panel/CloseButton` | `Label` | 100×32 | (0,0) | `關閉`；字級 20、Line Height 24、顏色 `#F4F7FF`、CENTER/CENTER、SHRINK |

`HelpOverlay` 根節點 @property 指派：

| @property | 指派對象 |
|---|---|
| `mask` | `Mask`（Node） |
| `closeButton` | `Panel/CloseButton`（Button） |
| `lineContentRoot` | `Panel/LineContent`（Node） |
| `paytableContentRoot` | `Panel/PaytableContent`（Node） |
| `rulesContentRoot` | `Panel/RulesContent`（Node） |

> 點擊 `Mask` 或 `CloseButton` 都會關閉（事件由 `HelpOverlay` 程式綁定）；`BlockInputEvents` 在根節點，阻擋底層操作列。`HelpOverlay` 內容不要手動加子節點。

完成後拖到 `assets/prefabs/slot53/` 產生 `HelpOverlay.prefab`。

---

## 7. 主場景：`assets/scenes/Slot53.scene`（已產生，規格如下）

- 場景根層只有 `Canvas`（附 `Camera` 子節點、`cc.Canvas`、`cc.Widget`、`Slot53App`、`SymbolLibrary`）。
- `Canvas` 的 local (0,0) 為畫面中心，節點位置如下；全部 UI 節點 Layer = `UI_2D`。
- `TopBar`／`ControlBar`／`FreeGamePanel`／`HelpOverlay` 節點內容與同名 prefab 相同；`FreeGamePanel` 與 `HelpOverlay` 的 Active 為 false。
- `FreeGameIntro`（免費遊戲報獎宣告卡／再觸發橫幅，放在 Canvas 最後、預設 Active false，附 `BlockInputEvents` 與全畫面點擊入口）節點樹：`Dim`、`Trails`、`StarDisc`、`Card`（`Bg`、`Border`、`CornerTL/TR/BL/BR`、`LeftLine`、`RightLine`、`Eyebrow`、`Title`、`CountNumber`、`CountSuffix`、`RuleText`、`PayoutPill(Bg, Label)`、`HintPill(Bg, Label)`）、`Sweep`、`Stardust`、`GoldDots`、`RetriggerBanner(Bg, Label)`；`FreeGameIntro` 元件 @property 指向 `reelView`、`freeGamePanel`、上述節點、`countLabel`／`payoutLabel`／`retriggerLabel` 與 `trailFrame`（fg_star_trail）／`stardustFrame`（fg_stardust）／`goldDotFrame`（fg_gold_dot）。星軌／星塵／金點由程式動態建立於容器並在退場清除；卡片與星盤執行時依 `reelView` 節點座標動態對齊盤面中央。
- 在 Canvas 下依序建立下列節點（**順序即為子節點順序，`Background` 必須最底層**）：

| 節點 | 類型 | 元件 | 尺寸 | 相對 Canvas 位置 | 內容 / 設定 |
|---|---|---|---|---|---|
| `Background` | 節點 + `Sprite` | Sprite | 1280×720 | (0, 0) | `bg_stars.png`；SIMPLE、CUSTOM（放在最前面、所有 UI 之下） |
| `TopBar` | 節點（內容同 TopBar.prefab） | TopBar | 1280×76 | (0, 322) | 根節點位置 |
| `ReelFrame` | 節點 + `Sprite` | Sprite | 818×502 | (-142, 17) | `panel_frame.png`；SLICED、CUSTOM（Border 44） |
| `ReelView` | 節點 + `ReelView` | ReelView | 782×466 | (-142, 17) | `symbolPrefab` = `Symbol.prefab`；`columnsRoot` = 子節點 `ColumnsRoot`；`symbolLibrary` = Canvas 的 `SymbolLibrary`（無 `anticipationFrame` 素材參照） |
| `ReelView/ColumnsRoot` | 空 Node | 無 | 782×466 | (0, 0) | 執行時由 ReelView 動態建立 5 欄符號帶（每欄 8 個 Symbol 物件池 + Mask 裁切）與 Mask 外的 `Effects` 特效層（以 PNG Sprite 分層顯示垂直能量通道；中獎無框改符號脈動＋壓暗） |
| `LineWinLabel` | `Label` | Label | 700×28 | (-142, -236) | 中獎線／本局贏分文字；字級 20、Line Height 24、顏色 `#FFD166`、粗體、**Active false（預設隱藏）** |
| `Sidebar` | 空 Node | 無 | 260×502 | (486, 17) | 右側欄容器 |
| `Sidebar/FreeGamePanel` | 節點（內容同 FreeGamePanel.prefab） | FreeGamePanel | 260×244 | (0, 129) | 相對 Sidebar；**Active false（預設隱藏）** |
| `Sidebar/BetInfoCard` | 節點 + `Sprite` | Sprite | 260×220 | (0, -112) | `panel_alt.png`；SLICED、CUSTOM |
| `Sidebar/BetInfoCard/Title` | `Label` | Label | 220×28 | (0, 78) | `下注資訊`；字級 20、Line Height 26、顏色 `#FFD166`、LEFT/CENTER、SHRINK |
| `Sidebar/BetInfoCard/BetName` | `Label` | Label | 120×24 | (-58, 34) | `目前下注`；字級 15、Line Height 20、顏色 `#9FB2DB`、LEFT/CENTER |
| `Sidebar/BetInfoCard/BetValue` | `Label` | Label | 90×26 | (72, 34) | `-`；字級 20、Line Height 24、顏色 `#F4F7FF`、RIGHT/CENTER |
| `Sidebar/BetInfoCard/LineName` | `Label` | Label | 120×24 | (-58, -8) | `線注（每線）`；同 BetName 樣式 |
| `Sidebar/BetInfoCard/LineValue` | `Label` | Label | 90×26 | (72, -8) | `-`；同 BetValue 樣式 |
| `Sidebar/BetInfoCard/LinesName` | `Label` | Label | 120×24 | (-58, -50) | `賠付線`；同 BetName 樣式 |
| `Sidebar/BetInfoCard/LinesValue` | `Label` | Label | 90×26 | (72, -50) | `10 條`；字級 20、Line Height 24、顏色 `#F4F7FF`、RIGHT/CENTER |
| `Sidebar/BetInfoCard/Note` | `Label` | Label | 220×38 | (0, -86) | `線注 = 總下注 ÷ 10` 換行 `左起連續 3 個以上相同符號派彩`；字級 13、Line Height 17、顏色 `#6F82AD`、LEFT/TOP、Wrap 勾選、SHRINK |
| `SkipCatcher` | 空 Node | 無 | 1280×720 | (0, 0) | 演出期間全畫面點擊跳過層（無渲染元件；位於 ControlBar 之前）；**Active false（預設隱藏）** |
| `ControlBar` | 節點（內容同 ControlBar.prefab） | ControlBar | 1280×104 | (0, -308) | 根節點位置 |
| `Toast` | 節點 + `Sprite` | Sprite | 520×64 | (0, 0) | `panel_alt.png`；SLICED、CUSTOM；提示訊息底板；**Active false（預設隱藏）** |
| `Toast/Label` | `Label` | Label | 480×40 | (0, 0) | 提示文字（餘額不足／再觸發／倍率升級）；字級 24、Line Height 28、顏色 `#FFD166`、粗體 |
| `HelpOverlay` | 節點（內容同 HelpOverlay.prefab） | HelpOverlay | 1280×720 | (0, 0) | **Active false（預設隱藏）** |
| `BannerOverlay` | 空 Node | 無 | 1280×720 | (0, 0) | 全屏演出橫幅（BIG WIN／MEGA WIN／免費遊戲結算）；**Active false（預設隱藏）** |
| `BannerOverlay/Mask` | `Sprite` | Sprite | 1280×720 | (0, 0) | `mask.png`；SIMPLE、CUSTOM |
| `BannerOverlay/Title` | `Label` | Label | 1000×70 | (0, 80) | 標題（`BIG WIN`／`MEGA WIN`／`免費遊戲`／`免費遊戲結束`）；字級 30、Line Height 38、顏色 `#FFD166`、粗體 |
| `BannerOverlay/Amount` | `Label` | Label | 1000×70 | (0, -10) | 金額／次數文字；字級 30、Line Height 38、顏色 `#F4F7FF`、粗體 |
| `BannerOverlay/Hint` | `Label` | Label | 800×30 | (0, -100) | `點擊或按空白鍵跳過`；字級 15、Line Height 20、顏色 `#9FB2DB` |

> `Sidebar/BetInfoCard/Note` 的兩行文字可用 Label 的換行（Enter）輸入；`LinesValue` 的「10 條」依 `slot53Config.ts` 的 `LINE_COUNT`，目前為 10。

### Canvas / Slot53App @property 指派

選取 `Canvas` → Inspector：

**Slot53App**

| @property | 指派對象 |
|---|---|
| `topBar` | `TopBar`（TopBar 元件的節點） |
| `controlBar` | `ControlBar` |
| `reelView` | `ReelView` |
| `freeGamePanel` | `Sidebar/FreeGamePanel` |
| `helpOverlay` | `HelpOverlay` |
| `symbolLibrary` | Canvas 自身的 `SymbolLibrary` 元件 |
| `betInfoBetLabel` | `Sidebar/BetInfoCard/BetValue`（Label） |
| `betInfoLineBetLabel` | `Sidebar/BetInfoCard/LineValue`（Label） |
| `lineWinLabel` | `LineWinLabel`（Label） |
| `toastNode` | `Toast`（Node） |
| `toastLabel` | `Toast/Label`（Label） |
| `bannerOverlay` | `BannerOverlay`（Node） |
| `bannerTitle` | `BannerOverlay/Title`（Label） |
| `bannerAmount` | `BannerOverlay/Amount`（Label） |
| `bannerHint` | `BannerOverlay/Hint`（Label） |
| `skipCatcher` | `SkipCatcher`（Node） |

**Canvas 上的 SymbolLibrary**（11 個 SpriteFrame 欄位；直接拖 `assets/textures/slot53/symbols/` 的 PNG SpriteFrame）：

| @property | 指派 SpriteFrame |
|---|---|
| `planet` | `symbols/symbol_planet.png` |
| `ship` | `symbols/symbol_ship.png` |
| `rover` | `symbols/symbol_rover.png` |
| `drill` | `symbols/symbol_drill.png` |
| `crystal` | `symbols/symbol_crystal.png` |
| `gold` | `symbols/symbol_gold.png` |
| `silver` | `symbols/symbol_silver.png` |
| `copper` | `symbols/symbol_copper.png` |
| `wild` | `symbols/symbol_wild.png` |
| `scatter` | `symbols/symbol_scatter.png` |
| `money` | `symbols/symbol_money.png` |

### ReelView @property 指派（節點 `ReelView`）

| @property | 指派對象 |
|---|---|
| `symbolPrefab` | `Symbol.prefab` |
| `columnsRoot` | `ReelView/ColumnsRoot`（Node） |
| `symbolLibrary` | Canvas 的 `SymbolLibrary` 元件（未指派時 Slot53App 也會在 onLoad 自動補上） |
| `fxCurtainFrame` / `fxWarmFlashFrame` / `fxStreakFrame` | `assets/textures/slot53/ui/fx_curtain.png`／`fx_warm_flash.png`／`fx_streak.png` 的 SpriteFrame |
| `fxRailCyanFrame` / `fxRailPurpleFrame` / `fxArcFrame` | `fx_rail_cyan.png`／`fx_rail_purple.png`／`fx_arc_line.png` 的 SpriteFrame |
| `fxCometCyanFrame` / `fxCometPurpleFrame` | `fx_comet_cyan.png`／`fx_comet_purple.png` 的 SpriteFrame |
| `fxPortFrame` | `fx_port.png` 的 SpriteFrame |
| `fxParticleCyanFrame` / `fxParticlePurpleFrame` | `fx_particle_cyan.png`／`fx_particle_purple.png` 的 SpriteFrame |

6. `Ctrl+S` 儲存場景。專案設定的起始場景可設為 `assets/scenes/Slot53.scene`（或直接開此場景點 Play）。

---

## 8. 預覽檢查清單

- [ ] **Console 無錯誤**：開啟 `Slot53.scene` 執行，Console 不出現 `symbolPrefab 尚未指派`、`symbolPrefab 根節點缺少 SymbolView 元件`、找不到元件等錯誤。
- [ ] **主畫面**：深色星空背景；上方列「星礦工坊 / 餘額 100,000 / 下注 50 / 贏分 0」；中央偏左金框機台內 5×3 共 15 格，示範盤面顯示全部 11 種符號（星球、採礦船、探測車、鑽頭、水晶、金礦、銀礦、銅礦、WILD、SCATTER、兩個星幣 250 與 50）；右側欄看得到「下注資訊」卡（免費遊戲面板隱藏）；下方操作列 7 顆按鈕完整顯示不重疊。
- [ ] **符號週邊**：WILD 顯示「WILD／核心能源」、SCATTER 顯示「SCATTER／傳送門」、星幣顯示金額（250 與 50），其他符號顯示中文名稱；框與文字不互相遮擋。
- [ ] **下注切換**：按 `-`／`+`，上方「下注」、下注投注匾額、右側「目前下注」與「線注（每線）」同步更新（50→線注 5；10→1；500→50）；切到 10 時 `-` 變成 disabled 外觀不可按，切到 500 時 `+` 變成 disabled 外觀不可按。
- [ ] **開始／自動**：按下有 Button 按壓回饋，但沒有轉輪或餘額變化（本步驟尚未接假後端）。
- [ ] **加速／音效開關**：加速鈕點擊循環「一般／快／急速」並變色（轉動中也可按，下一轉生效），音效點擊在「開／關」切換；重新開啟預覽後狀態保留（localStorage）。預設：加速一般、音效開。
- [ ] **賠付表**：點「說明」→ 彈窗開啟，底層操作列被鎖住不可點；左欄 10 個連線小圖、中欄 8 個一般符號賠付表每列左側有對應符號小圖示（透明底、不變形、與名稱對照，數值與 `slot53Config.ts` 一致）、右欄 Scatter／星幣收集（滿 6 升級、上限 ×10、倍率不套收集金額）／連線 WILD／大獎分級文字完整可讀不溢出；點「關閉」或點擊遮罩關閉，關閉後操作列恢復可用。
- [ ] **預設隱藏**：`HelpOverlay` 與 `FreeGamePanel` 節點在場景中 Active 未勾選；執行初期看不到它們。想檢查免費遊戲面板樣式，可在執行前暫時把 `FreeGamePanel` 的 Active 打開（或之後由 `Slot53App.setFreeGameInfo({ remaining: 8, multiplier: 2, progress: 3, totalWin: 1200 })` 顯示）。
- [ ] **中獎高亮（選用）**：中獎時中獎符號保持原亮度並輕微放大脈動（1.0↔1.04，150×1.04＝156＜格距 158 不重疊），其餘符號明顯壓暗；逐線輪播只亮該線，輪播完全部中獎線符號維持亮與脈動、其餘仍暗，下一轉開始才全部還原；期待演出單欄聚焦（純 PNG Sprite 垂直能量通道：青藍光幕＋速度紋、雙軌彗星光束、上下投射光口、≤12 顆星塵粒子、繞開 SCATTER 本體的引力連線；聚光燈壓暗其餘欄非 SCATTER、已停 SCATTER 脈動 ≤1.08，最後一個未停欄位雙軌與粒子轉青白＋電紫且光束更密更快），收在盤面內緣不與金框／鄰欄重疊；空檔只熄光效且連線不指舊欄，集滿暖金閃光同步退場，急停 0ms 硬復原無殘留。
- [ ] **9-slice 外觀**：面板、按鈕、進度條邊角不變形、不模糊。
