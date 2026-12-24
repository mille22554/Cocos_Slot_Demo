// 說明彈窗：框架與標題由 prefab 提供（HelpOverlay.prefab），
// 內容列（賠付線小圖、符號賠付表、規則文字）依 slot53Config.ts 動態生成
import {
  _decorator,
  BlockInputEvents,
  Button,
  Component,
  Graphics,
  Label,
  Layers,
  Node,
  Sorting2D,
  Sprite,
  TTFFont,
  UITransform,
} from 'cc';
import type { SpriteFrame } from 'cc';
import {
  BIG_WIN_THRESHOLD,
  LINE_BET_DIVISOR,
  LINE_COUNT,
  LINE_PAYOUTS,
  LINES,
  MAX_FREE_MULTIPLIER,
  MEGA_WIN_THRESHOLD,
  MONEY_MULTIPLIERS,
  MULTIPLIER_UPGRADE_PROGRESS,
  REGULAR_SYMBOLS,
  SCATTER_AWARDS,
  SYMBOL_LABELS,
} from '../common/slot53Config';
import { THEME } from '../common/theme';
import { hexColor } from '../common/uiKit';
import { SymbolLibrary } from './SymbolLibrary';

const { ccclass, property } = _decorator;

// 特殊符號（WILD／MONEY／SCATTER）說明圖示尺寸
const SPECIAL_ICON_SIZE = 28;

interface DynamicLabelOptions {
  fontSize?: number;
  lineHeight?: number;
  color?: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'center' | 'bottom';
  wrap?: boolean;
  bold?: boolean;
}

function createDynamicNode(
  name: string,
  parent: Node,
  width: number,
  height: number,
  x = 0,
  y = 0,
): Node {
  const node = new Node(name);
  node.layer = Layers.Enum.UI_2D;
  const transform = node.addComponent(UITransform);
  transform.setContentSize(width, height);
  transform.setAnchorPoint(0.5, 0.5);
  parent.addChild(node);
  node.setPosition(x, y, 0);
  return node;
}

function createDynamicLabel(
  parent: Node,
  text: string,
  options: DynamicLabelOptions,
  font: TTFFont | null,
): Label {
  const fontSize = options.fontSize ?? 14;
  const lineHeight = options.lineHeight ?? fontSize + 4;
  const width = options.width ?? 200;
  const height = options.height ?? lineHeight + 2;
  // 文字清晰化：節點 scale 0.5，fontSize / lineHeight / 尺寸加倍，視覺大小與位置不變
  const node = createDynamicNode('Label', parent, width * 2, height * 2, options.x ?? 0, options.y ?? 0);
  node.setScale(0.5, 0.5, 1);
  const label = node.addComponent(Label);
  label.string = text;
  label.fontSize = fontSize * 2;
  label.lineHeight = lineHeight * 2;
  label.color = hexColor(options.color ?? THEME.textSecondary);
  label.overflow = Label.Overflow.SHRINK;
  label.enableWrapText = options.wrap ?? false;
  label.cacheMode = Label.CacheMode.CHAR;
  label.isBold = false;
  if (font) {
    label.font = font;
  }
  if (options.align === 'left') {
    label.horizontalAlign = Label.HorizontalAlign.LEFT;
  } else if (options.align === 'right') {
    label.horizontalAlign = Label.HorizontalAlign.RIGHT;
  } else {
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
  }
  if (options.valign === 'top') {
    label.verticalAlign = Label.VerticalAlign.TOP;
  } else if (options.valign === 'bottom') {
    label.verticalAlign = Label.VerticalAlign.BOTTOM;
  } else {
    label.verticalAlign = Label.VerticalAlign.CENTER;
  }
  const sorting = node.addComponent(Sorting2D);
  sorting.sortingLayer = 0;
  sorting.sortingOrder = 420;
  return label;
}

/** 動態符號小圖示（賠付表用，與盤面共用同一批 SpriteFrame；透明底等比顯示） */
function createDynamicSymbolIcon(
  parent: Node,
  frame: SpriteFrame | null,
  size: number,
  x: number,
  y: number,
): Node {
  const node = createDynamicNode('SymbolIcon', parent, size, size, x, y);
  const sprite = node.addComponent(Sprite);
  // 先 CUSTOM 再指派 spriteFrame，避免預設 TRIMMED 把 UITransform 改成 trim 尺寸
  sprite.type = Sprite.Type.SIMPLE;
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.spriteFrame = frame;
  const transform = node.getComponent(UITransform);
  transform?.setContentSize(size, size);
  const sorting = node.addComponent(Sorting2D);
  sorting.sortingLayer = 0;
  sorting.sortingOrder = 415;
  return node;
}

@ccclass('HelpOverlay')
export class HelpOverlay extends Component {
  @property(Node) mask: Node | null = null;
  @property(Button) closeButton: Button | null = null;
  @property(Node) lineContentRoot: Node | null = null;
  @property(Node) paytableContentRoot: Node | null = null;
  @property(Node) rulesContentRoot: Node | null = null;
  @property(TTFFont) regularFont: TTFFont | null = null;
  @property(TTFFont) boldFont: TTFFont | null = null;

  private onCloseCallback: (() => void) | null = null;
  private initialized = false;
  private contentBuilt = false;

  /** Slot53App.onLoad 呼叫：綁定關閉事件、產生內容、預設隱藏 */
  setup(onClose?: () => void): void {
    this.onCloseCallback = onClose ?? null;
    this.ensureInitialized();
    this.node.active = false;
  }

  open(): void {
    this.ensureInitialized();
    this.node.active = true;
  }

  close(): void {
    if (!this.node.active) {
      return;
    }
    this.node.active = false;
    this.onCloseCallback?.();
  }

  isOpen(): boolean {
    return this.node.active;
  }

  /** 往上找場景 Canvas 上的 SymbolLibrary（與盤面共用同一批符號 SpriteFrame） */
  private findSymbolLibrary(): SymbolLibrary | null {
    for (let node: Node | null = this.node; node; node = node.parent) {
      const library = node.getComponent(SymbolLibrary);
      if (library) {
        return library;
      }
    }
    return null;
  }

  private ensureInitialized(): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    if (!this.node.getComponent(BlockInputEvents)) {
      this.node.addComponent(BlockInputEvents);
    }
    if (this.mask) {
      this.mask.on(Node.EventType.TOUCH_END, () => this.close(), this);
    }
    if (this.closeButton) {
      this.closeButton.node.on(Button.EventType.CLICK, () => this.close(), this);
    }
    this.ensureContent();
  }

  private ensureContent(): void {
    if (this.contentBuilt) {
      return;
    }
    this.contentBuilt = true;
    this.buildLineContent();
    this.buildPaytableContent();
    this.buildRulesContent();
  }

  private addLabel(root: Node, text: string, options: DynamicLabelOptions = {}): Label {
    const font = options.bold ? this.boldFont : this.regularFont;
    return createDynamicLabel(root, text, options, font);
  }

  // ── 左欄：10 條連線小圖（容器 290×360，文字左右內縮）──
  private buildLineContent(): void {
    const root = this.lineContentRoot;
    if (!root) {
      return;
    }
    this.addLabel(root, `賠付線（${LINE_COUNT} 條）`, {
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 266,
      height: 28,
      x: 0,
      y: 165,
      align: 'left',
      bold: true,
    });

    const columnX = [-80, 60];
    const rowStartY = 111;
    const rowStep = 50;
    for (let lineIndex = 0; lineIndex < LINES.length; lineIndex += 1) {
      const colGroup = Math.floor(lineIndex / 5);
      const rowIndex = lineIndex % 5;
      this.createLineMiniBoard(root, lineIndex, columnX[colGroup], rowStartY - rowIndex * rowStep);
    }

    this.addLabel(
      root,
      ['亮色格為該連線經過的格子；', '左起連續 3 個以上相同符號派彩，', '每線只賠最高一組。'].join('\n'),
      {
        fontSize: 13,
        lineHeight: 18,
        color: THEME.textMuted,
        width: 266,
        height: 56,
        x: 0,
        y: -147,
        align: 'left',
        valign: 'top',
        wrap: true,
      },
    );
  }

  private createLineMiniBoard(root: Node, lineIndex: number, x: number, y: number): void {
    const item = createDynamicNode(`Line_${lineIndex + 1}`, root, 130, 40, x, y);
    this.addLabel(item, String(lineIndex + 1), {
      fontSize: 15,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 26,
      height: 22,
      x: -48,
      y: 0,
      align: 'center',
    });

    const board = createDynamicNode('Board', item, 68, 34, 8, 0);
    const graphics = board.addComponent(Graphics);
    const boardSorting = board.addComponent(Sorting2D);
    boardSorting.sortingLayer = 0;
    boardSorting.sortingOrder = 415;
    const cellW = 12;
    const cellH = 10;
    const gapX = 2;
    const gapY = 2;
    const startX = -((5 * cellW + 4 * gapX) - cellW) / 2;
    const startY = (3 * cellH + 2 * gapY - cellH) / 2;

    graphics.fillColor = hexColor(THEME.lineCell);
    for (let col = 0; col < 5; col += 1) {
      for (let row = 0; row < 3; row += 1) {
        const cx = startX + col * (cellW + gapX);
        const cy = startY - row * (cellH + gapY);
        graphics.roundRect(cx - cellW / 2, cy - cellH / 2, cellW, cellH, 3);
        graphics.fill();
      }
    }

    graphics.fillColor = hexColor(THEME.lineActive);
    const rows = LINES[lineIndex];
    for (let col = 0; col < 5; col += 1) {
      const cy = startY - rows[col] * (cellH + gapY);
      const cx = startX + col * (cellW + gapX);
      graphics.roundRect(cx - cellW / 2, cy - cellH / 2, cellW, cellH, 3);
      graphics.fill();
    }
  }

  // ── 中欄：符號賠付表（容器 300×500，文字左右內縮）──────
  private buildPaytableContent(): void {
    const root = this.paytableContentRoot;
    if (!root) {
      return;
    }
    this.addLabel(root, '符號賠付（線注倍數）', {
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 276,
      height: 28,
      x: 0,
      y: 195,
      align: 'left',
      bold: true,
    });

    // 每列配置：左側 22×22 符號小圖示（-147..-125），右側名稱文字（-116..-4），再右側為 3／4／5 連賠付
    const iconX = -136;
    const iconSize = 22;
    const nameX = -60;
    const nameW = 112;
    const payX = [45, 85, 125];
    const headerY = 157;
    const symbolLibrary = this.findSymbolLibrary();
    this.addLabel(root, '符號', {
      fontSize: 16,
      lineHeight: 20,
      color: THEME.textPrimary,
      width: nameW,
      height: 22,
      x: nameX,
      y: headerY,
      align: 'left',
      bold: true,
    });
    const headers = ['3連', '4連', '5連'];
    for (let i = 0; i < headers.length; i += 1) {
      this.addLabel(root, headers[i], {
        fontSize: 16,
        lineHeight: 20,
        color: THEME.textPrimary,
        width: 38,
        height: 22,
        x: payX[i],
        y: headerY,
        bold: true,
      });
    }

    const rowStartY = 127;
    const rowStep = 28;
    for (let i = 0; i < REGULAR_SYMBOLS.length; i += 1) {
      const symbol = REGULAR_SYMBOLS[i];
      const y = rowStartY - i * rowStep;
      // 用 SymbolLibrary 同一批 SpriteFrame（透明底、無框）畫小圖示，名稱緊接在圖示右側
      createDynamicSymbolIcon(root, symbolLibrary?.getFrame(symbol) ?? null, iconSize, iconX, y);
      this.addLabel(root, `${SYMBOL_LABELS[symbol]} ${symbol}`, {
        fontSize: 15,
        lineHeight: 20,
        color: THEME.textPrimary,
        width: nameW,
        height: 22,
        x: nameX,
        y,
        align: 'left',
      });
      const payouts = LINE_PAYOUTS[symbol];
      for (let j = 0; j < 3; j += 1) {
        this.addLabel(root, String(payouts[j]), {
          fontSize: 15,
          lineHeight: 20,
          color: THEME.textPrimary,
          width: 38,
          height: 22,
          x: payX[j],
          y,
        });
      }
    }

    // 特殊符號說明：左側 28×28 圖示（與賠付表列同一批 SpriteFrame），右側文字寬 264 不貼邊
    createDynamicSymbolIcon(root, symbolLibrary?.getFrame('WILD') ?? null, SPECIAL_ICON_SIZE, -133, -102);
    this.addLabel(
      root,
      [
        'WILD 核心能源：代替一般符號，',
        '不代替 SCATTER／MONEY。',
        '整線 5 個 WILD 以星球 5 連計；',
        '同線同時可判時取金額高者。',
      ].join('\n'),
      {
        fontSize: 15,
        lineHeight: 17,
        color: THEME.textSecondary,
        width: 264,
        height: 72,
        x: 18,
        y: -124,
        align: 'left',
        valign: 'top',
        wrap: true,
      },
    );

    createDynamicSymbolIcon(root, symbolLibrary?.getFrame('MONEY') ?? null, SPECIAL_ICON_SIZE, -133, -182);
    this.addLabel(
      root,
      [
        'MONEY 星幣：金額 = 總下注 × 倍數。',
        '基本局需盤面有至少 1 個 WILD 才',
        '收集全部星幣（多個 WILD 不重複）；',
        '免費局自動收集。',
      ].join('\n'),
      {
        fontSize: 15,
        lineHeight: 17,
        color: THEME.textSecondary,
        width: 264,
        height: 72,
        x: 18,
        y: -204,
        align: 'left',
        valign: 'top',
        wrap: true,
      },
    );
  }

  // ── 右欄：規則文字（容器 440×550，標籤寬度 420 留左右內距）──
  private buildRulesContent(): void {
    const root = this.rulesContentRoot;
    if (!root) {
      return;
    }
    const width = 420;
    const bodyLineHeight = 18;
    const bodyHeight = (lines: number): number => lines * bodyLineHeight + 2;

    this.addLabel(root, 'Scatter 與免費遊戲', {
      fontSize: 20,
      lineHeight: 24,
      color: THEME.accent,
      width: 386,
      height: 24,
      x: 17,
      y: 252,
      align: 'left',
      bold: true,
    });
    // SCATTER 圖示緊鄰 Scatter 標題左側（與標題文字起點相距 6px，不孤立在欄位右界）
    const symbolLibrary = this.findSymbolLibrary();
    createDynamicSymbolIcon(root, symbolLibrary?.getFrame('SCATTER') ?? null, SPECIAL_ICON_SIZE, -196, 252);
    // 手動換行：每行留足右側內距，括號與其內容不拆行
    const scatterLines = SCATTER_AWARDS.map(
      (award) => `・${award.count} 個：總下注 ×${award.payMultiplier}，免費遊戲 ${award.freeSpins} 次`,
    );
    const scatterText = [
      ...scatterLines,
      '・免費遊戲中再出現 3 個以上：',
      '再觸發，次數累加，派彩照付。',
      '・免費局不扣款，下注沿用觸發當局（期間不可改下注）。',
    ].join('\n');
    this.addLabel(root, scatterText, {
      fontSize: 15,
      lineHeight: bodyLineHeight,
      color: THEME.textSecondary,
      width,
      height: bodyHeight(scatterLines.length + 3),
      x: 0,
      y: 179,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    this.addLabel(root, '星幣收集與倍率', {
      fontSize: 20,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x: 0,
      y: 102,
      align: 'left',
      bold: true,
    });
    const multiplierEntries = MONEY_MULTIPLIERS.map((item) => `${item.multiplier}（${item.weight}%）`);
    const moneyText = [
      `・倍數（權重）：${multiplierEntries.slice(0, 2).join('、')}、`,
      multiplierEntries.slice(2).join('、'),
      '・金額 = 總下注 × 倍數。',
      '・基本局：盤面有至少 1 個 WILD 才收集',
      '全部星幣（多個 WILD 不重複）。',
      `・免費局：自動收集；每個星幣進度 +1，`,
      `滿 ${MULTIPLIER_UPGRADE_PROGRESS} 倍率 +1（上限 ×${MAX_FREE_MULTIPLIER}），下一局套用、進度歸零。`,
      '・免費局倍率只套用連線與 Scatter，不套用收集金額。',
      '・基本局倍率固定 ×1，進度不累積。',
    ].join('\n');
    this.addLabel(root, moneyText, {
      fontSize: 15,
      lineHeight: bodyLineHeight,
      color: THEME.textSecondary,
      width,
      height: bodyHeight(9),
      x: 0,
      y: 2,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    this.addLabel(root, '連線與 WILD', {
      fontSize: 20,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x: 0,
      y: -102,
      align: 'left',
      bold: true,
    });
    const lineText = [
      '・左起連續 3 個以上相同符號派彩，每線只賠最高一組。',
      `・線注 = 總下注 ÷ ${LINE_BET_DIVISOR}；共 ${LINE_COUNT} 條連線。`,
      '・WILD 代替一般符號，不代替 SCATTER／MONEY；',
      '整線 5 個 WILD 以星球 5 連計，同線取金額高者。',
    ].join('\n');
    this.addLabel(root, lineText, {
      fontSize: 15,
      lineHeight: bodyLineHeight,
      color: THEME.textSecondary,
      width,
      height: bodyHeight(4),
      x: 0,
      y: -157,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    this.addLabel(root, '大獎分級（演出用）', {
      fontSize: 20,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x: 0,
      y: -216,
      align: 'left',
      bold: true,
    });
    this.addLabel(
      root,
      `・本局派彩÷總下注≥${BIG_WIN_THRESHOLD}：BIG WIN；≥${MEGA_WIN_THRESHOLD}：MEGA WIN。`,
      {
        fontSize: 15,
        lineHeight: bodyLineHeight,
        color: THEME.textSecondary,
        width,
        height: bodyHeight(1),
        x: 0,
        y: -244,
        align: 'left',
        valign: 'top',
        wrap: true,
      },
    );
  }
}
