// 說明彈窗：10 條連線小圖、符號賠付表、Scatter／免費遊戲規則、收集與倍率規則
// 所有內容皆從 common/slot53Config.ts 讀取，不另外寫死一份
import { _decorator, BlockInputEvents, Component, Graphics } from 'cc';
import type { Node } from 'cc';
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
import {
  createButton,
  createLabel,
  createPanel,
  createUiNode,
  hexColor,
} from '../common/uiKit';

const { ccclass } = _decorator;

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;
const PANEL_WIDTH = 1120;
const PANEL_HEIGHT = 640;

@ccclass('HelpOverlay')
export class HelpOverlay extends Component {
  private onCloseCallback: (() => void) | null = null;
  private built = false;

  build(onClose?: () => void): void {
    if (this.built) {
      return;
    }
    this.built = true;
    this.onCloseCallback = onClose ?? null;

    if (!this.node.getComponent(BlockInputEvents)) {
      this.node.addComponent(BlockInputEvents);
    }

    // 半透明遮罩（點擊遮罩可關閉）
    const mask = createUiNode('Mask', this.node, DESIGN_WIDTH, DESIGN_HEIGHT, 0, 0);
    const maskGraphics = mask.addComponent(Graphics);
    maskGraphics.fillColor = hexColor(THEME.mask, 195);
    maskGraphics.rect(-DESIGN_WIDTH / 2, -DESIGN_HEIGHT / 2, DESIGN_WIDTH, DESIGN_HEIGHT);
    maskGraphics.fill();
    mask.on(Node.EventType.TOUCH_END, () => this.close());

    // 彈窗本體
    const panel = createPanel(
      this.node,
      'Panel',
      PANEL_WIDTH,
      PANEL_HEIGHT,
      0,
      0,
      THEME.overlayPanel,
      THEME.overlayPanelBorder,
      24,
      3,
    );
    const root = panel.node;

    createLabel(root, '玩法說明', {
      name: 'PanelTitle',
      fontSize: 28,
      lineHeight: 34,
      color: THEME.textPrimary,
      width: 400,
      height: 38,
      x: 0,
      y: 288,
      align: 'center',
      valign: 'center',
    });

    this.buildLineSection(root);
    this.buildPaytableSection(root);
    this.buildRulesSection(root);

    createButton(root, {
      name: 'CloseButton',
      text: '關閉',
      width: 110,
      height: 42,
      x: 486,
      y: -284,
      fontSize: 20,
      fill: THEME.buttonFill,
      stroke: THEME.buttonStroke,
      textColor: THEME.buttonText,
      radius: 14,
      onClick: () => this.close(),
    });

    this.node.active = false;
  }

  open(): void {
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

  private buildLineSection(root: Node): void {
    createLabel(root, `賠付線（${LINE_COUNT} 條）`, {
      name: 'LineSectionTitle',
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 290,
      height: 28,
      x: -405,
      y: 250,
      align: 'left',
      valign: 'center',
    });

    const columnX = [-485, -345];
    const rowStartY = 196;
    const rowStep = 50;
    for (let lineIndex = 0; lineIndex < LINES.length; lineIndex += 1) {
      const colGroup = Math.floor(lineIndex / 5);
      const rowIndex = lineIndex % 5;
      const x = columnX[colGroup];
      const y = rowStartY - rowIndex * rowStep;
      this.createLineMiniBoard(root, lineIndex, x, y);
    }

    createLabel(root, '亮色格為該連線經過的格子；左起連續 3 個以上相同符號派彩，每線只賠最高一組。', {
      name: 'LineNote',
      fontSize: 13,
      lineHeight: 18,
      color: THEME.textMuted,
      width: 290,
      height: 48,
      x: -405,
      y: -66,
      align: 'left',
      valign: 'top',
      wrap: true,
    });
  }

  private createLineMiniBoard(root: Node, lineIndex: number, x: number, y: number): void {
    const item = createUiNode(`Line_${lineIndex + 1}`, root, 130, 40, x, y);

    createLabel(item, String(lineIndex + 1), {
      name: 'Index',
      fontSize: 16,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 26,
      height: 22,
      x: -48,
      y: 0,
      align: 'center',
      valign: 'center',
    });

    const board = createUiNode('Board', item, 68, 34, 8, 0);
    const graphics = board.addComponent(Graphics);
    const cellW = 12;
    const cellH = 10;
    const gapX = 2;
    const gapY = 2;
    const startX = -((5 * cellW + 4 * gapX) - cellW) / 2;
    const startY = ((3 * cellH + 2 * gapY) - cellH) / 2;

    // 全部格子底色
    graphics.fillColor = hexColor(THEME.lineCell);
    for (let col = 0; col < 5; col += 1) {
      for (let row = 0; row < 3; row += 1) {
        const cx = startX + col * (cellW + gapX);
        const cy = startY - row * (cellH + gapY);
        graphics.roundRect(cx - cellW / 2, cy - cellH / 2, cellW, cellH, 3);
        graphics.fill();
      }
    }
    // 該連線路徑
    graphics.fillColor = hexColor(THEME.lineActive);
    const rows = LINES[lineIndex];
    for (let col = 0; col < 5; col += 1) {
      const row = rows[col];
      const cx = startX + col * (cellW + gapX);
      const cy = startY - row * (cellH + gapY);
      graphics.roundRect(cx - cellW / 2, cy - cellH / 2, cellW, cellH, 3);
      graphics.fill();
    }
  }

  private buildPaytableSection(root: Node): void {
    createLabel(root, '符號賠付（線注倍數）', {
      name: 'PaytableTitle',
      fontSize: 20,
      lineHeight: 26,
      color: THEME.accent,
      width: 300,
      height: 28,
      x: -80,
      y: 250,
      align: 'left',
      valign: 'center',
    });

    const nameX = -135;
    const payX = [-35, 5, 45];
    const headerY = 212;
    createLabel(root, '符號', {
      name: 'PaytableHeaderName',
      fontSize: 15,
      lineHeight: 20,
      color: THEME.textSecondary,
      width: 130,
      height: 22,
      x: nameX,
      y: headerY,
      align: 'left',
      valign: 'center',
    });
    const headers = ['3連', '4連', '5連'];
    for (let i = 0; i < headers.length; i += 1) {
      createLabel(root, headers[i], {
        name: `PaytableHeader${i + 3}`,
        fontSize: 15,
        lineHeight: 20,
        color: THEME.textSecondary,
        width: 38,
        height: 22,
        x: payX[i],
        y: headerY,
        align: 'center',
        valign: 'center',
      });
    }

    const rowStartY = 182;
    const rowStep = 28;
    for (let i = 0; i < REGULAR_SYMBOLS.length; i += 1) {
      const symbol = REGULAR_SYMBOLS[i];
      const y = rowStartY - i * rowStep;
      createLabel(root, `${SYMBOL_LABELS[symbol]} ${symbol}`, {
        name: `PaytableName_${symbol}`,
        fontSize: 15,
        lineHeight: 20,
        color: THEME.textPrimary,
        width: 130,
        height: 22,
        x: nameX,
        y,
        align: 'left',
        valign: 'center',
      });
      const payouts = LINE_PAYOUTS[symbol];
      for (let j = 0; j < 3; j += 1) {
        createLabel(root, String(payouts[j]), {
          name: `Paytable_${symbol}_${j + 3}`,
          fontSize: 15,
          lineHeight: 20,
          color: THEME.textPrimary,
          width: 38,
          height: 22,
          x: payX[j],
          y,
          align: 'center',
          valign: 'center',
        });
      }
    }

    const wildText =
      'WILD 核心能源：代替一般符號，不代替 SCATTER／MONEY。整線 5 個 WILD 以星球 5 連計；同線同時可判時取金額高者。';
    createLabel(root, wildText, {
      name: 'WildNote',
      fontSize: 13,
      lineHeight: 17,
      color: THEME.textSecondary,
      width: 300,
      height: 58,
      x: -80,
      y: -62,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    const moneyText =
      'MONEY 星幣：金額 = 總下注 × 倍數。基本局需盤面有至少 1 個 WILD 才收集全部星幣（多個 WILD 不重複）；免費局自動收集。';
    createLabel(root, moneyText, {
      name: 'MoneyNote',
      fontSize: 13,
      lineHeight: 17,
      color: THEME.textSecondary,
      width: 300,
      height: 58,
      x: -80,
      y: -128,
      align: 'left',
      valign: 'top',
      wrap: true,
    });
  }

  private buildRulesSection(root: Node): void {
    const x = 322;
    const width = 440;

    createLabel(root, 'Scatter 與免費遊戲', {
      name: 'ScatterTitle',
      fontSize: 18,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 26,
      x,
      y: 250,
      align: 'left',
      valign: 'center',
    });

    const scatterText = [
      ...SCATTER_AWARDS.map(
        (award) => `・${award.count} 個：總下注 ×${award.payMultiplier}，免費遊戲 ${award.freeSpins} 次`,
      ),
      '・免費遊戲中再出現 3 個以上：再觸發，次數累加，派彩照付。',
      '・免費局不扣款，下注沿用觸發當局（期間不可改下注）。',
    ].join('\n');
    createLabel(root, scatterText, {
      name: 'ScatterBody',
      fontSize: 14,
      lineHeight: 18,
      color: THEME.textSecondary,
      width,
      height: 96,
      x,
      y: 184,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    createLabel(root, '星幣收集與倍率', {
      name: 'MoneyTitle',
      fontSize: 18,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x,
      y: 118,
      align: 'left',
      valign: 'center',
    });

    const multiplierList = MONEY_MULTIPLIERS.map((item) => `${item.multiplier}（${item.weight}%）`).join('、');
    const moneyText = [
      `・倍數（權重）：${multiplierList}`,
      '・金額 = 總下注 × 倍數。',
      '・基本局：盤面有至少 1 個 WILD 才收集全部星幣（多個 WILD 不重複）。',
      `・免費局：自動收集；每個星幣進度 +1，滿 ${MULTIPLIER_UPGRADE_PROGRESS} 倍率 +1（上限 ×${MAX_FREE_MULTIPLIER}），下一局套用、進度歸零。`,
      '・免費局倍率只套用連線與 Scatter，不套用收集金額。',
      '・基本局倍率固定 ×1，進度不累積。',
    ].join('\n');
    createLabel(root, moneyText, {
      name: 'MoneyBody',
      fontSize: 14,
      lineHeight: 18,
      color: THEME.textSecondary,
      width,
      height: 138,
      x,
      y: 31,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    createLabel(root, '連線與 WILD', {
      name: 'LineRulesTitle',
      fontSize: 18,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x,
      y: -58,
      align: 'left',
      valign: 'center',
    });

    const lineText = [
      '・左起連續 3 個以上相同符號派彩，每線只賠最高一組。',
      `・線注 = 總下注 ÷ ${LINE_BET_DIVISOR}；共 ${LINE_COUNT} 條連線。`,
      '・WILD 代替一般符號，不代替 SCATTER／MONEY；整線 5 個 WILD 以星球 5 連計，同線取金額高者。',
    ].join('\n');
    createLabel(root, lineText, {
      name: 'LineRulesBody',
      fontSize: 14,
      lineHeight: 18,
      color: THEME.textSecondary,
      width,
      height: 90,
      x,
      y: -116,
      align: 'left',
      valign: 'top',
      wrap: true,
    });

    createLabel(root, '大獎分級（演出用）', {
      name: 'BigWinTitle',
      fontSize: 18,
      lineHeight: 24,
      color: THEME.accent,
      width,
      height: 24,
      x,
      y: -180,
      align: 'left',
      valign: 'center',
    });

    const bigWinText = `・本局派彩 ÷ 總下注 ≥ ${BIG_WIN_THRESHOLD}：BIG WIN；≥ ${MEGA_WIN_THRESHOLD}：MEGA WIN。`;
    createLabel(root, bigWinText, {
      name: 'BigWinBody',
      fontSize: 14,
      lineHeight: 18,
      color: THEME.textSecondary,
      width,
      height: 38,
      x,
      y: -214,
      align: 'left',
      valign: 'top',
      wrap: true,
    });
  }
}
