// Debug Panel (DOM overlay, no Cocos): only built when shared strict-local/editor-preview debug policy allows it
import type { DebugScenario } from '../server/types';
import { shouldShowDebugPanel } from '../common/slot53Config';
import { SPEED_TIER_LABELS } from '../common/speedTiers';
import type { SpeedTier } from '../common/speedTiers';

export interface DebugPanelAccess {
  hostname?: string | null;
  isPreview?: boolean;
  debugParam?: string | null;
}

export interface DebugPanelSnapshot {
  state: string;
  balance: number;
  bet: number;
  seed: number;
  speedTier: SpeedTier;
  autoActive: boolean;
  freeGameActive: boolean;
  queue: readonly DebugScenario[];
}

export interface DebugPanelCallbacks {
  getSnapshot: () => DebugPanelSnapshot;
  setSeed: (seed: number) => void;
  queueScenario: (scenario: DebugScenario) => void;
  removeScenario: (index: number) => void;
  clearScenarios: () => void;
  addCredits: (amount: number) => void;
  setSpeedTier: (tier: SpeedTier) => void;
  toggleAuto: () => void;
}

type StatusKey = 'state' | 'balance' | 'bet' | 'seed' | 'free' | 'speed' | 'auto';

const SCENARIO_BUTTONS: readonly { id: DebugScenario; label: string; title: string }[] = [
  { id: 'trigger-free', label: '觸發免費', title: '下一局強制 3 個 SCATTER 觸發免費遊戲' },
  { id: 'big-win', label: '大獎', title: '下一局強制 BIG WIN 以上' },
  { id: 'wild-collect', label: 'WILD 收集', title: '下一局強制 1 WILD + 4 個 MONEY' },
  { id: 'retrigger', label: '再觸發', title: '僅免費局有效；可先排「觸發免費」再排「再觸發」' },
];

const SCENARIO_LABELS: Record<DebugScenario, string> = {
  'trigger-free': '觸發免費',
  'big-win': '大獎',
  'wild-collect': 'WILD 收集',
  retrigger: '再觸發',
};

const FONT_FAMILY = 'system-ui, -apple-system, "Noto Sans TC", sans-serif';
const FONT = `12px/1.5 ${FONT_FAMILY}`;
const COLORS = { bg: '#10162E', panel: '#182040', border: '#33406E', accent: '#DEB969', text: '#F4F7FF', muted: '#9FB2DB' };
const ROOT_STYLE = `position:fixed;top:10px;right:10px;z-index:99999;width:300px;font:${FONT};color:${COLORS.text};user-select:none;`;
const TOGGLE_STYLE = `display:block;width:100%;padding:5px 10px;background:${COLORS.panel};color:${COLORS.accent};border:1px solid ${COLORS.border};border-radius:6px 6px 0 0;cursor:pointer;font-weight:700;text-align:left;`;
const CONTENT_STYLE = `display:block;box-sizing:border-box;width:100%;max-height:82vh;overflow-y:auto;padding:8px 10px 10px;background:rgba(16,22,46,.96);border:1px solid ${COLORS.border};border-top:none;border-radius:0 0 6px 6px;`;
const SECTION_STYLE = `border-top:1px solid rgba(51,64,110,.75);margin-top:8px;padding-top:6px;`;
const TITLE_STYLE = `color:${COLORS.accent};font-weight:700;margin-bottom:4px;`;
const NOTE_STYLE = `color:${COLORS.muted};font-size:11px;line-height:1.4;margin-bottom:5px;`;
const ROW_STYLE = `display:flex;gap:6px;align-items:center;`;
const INPUT_STYLE = `flex:1;min-width:0;box-sizing:border-box;padding:4px 6px;border:1px solid ${COLORS.border};border-radius:4px;background:${COLORS.bg};color:${COLORS.text};font:${FONT};`;
const BUTTON_STYLE = `flex:1;padding:4px 6px;border:1px solid ${COLORS.border};border-radius:4px;background:${COLORS.panel};color:${COLORS.text};font:${FONT};cursor:pointer;`;
const QUEUE_STYLE = `display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;min-height:18px;`;
const QUEUE_ITEM_STYLE = `padding:2px 6px;border:1px solid ${COLORS.border};border-radius:10px;background:#223060;color:${COLORS.text};font:11px/1.4 ${FONT_FAMILY};cursor:pointer;`;

const STATUS_ROWS: readonly [StatusKey, string][] = [
  ['state', '狀態'],
  ['balance', '餘額'],
  ['bet', '下注'],
  ['seed', '目前 Seed'],
  ['free', '免費遊戲'],
  ['speed', '加速'],
  ['auto', '自動'],
];

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.style.cssText = style;
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('zh-TW') : String(value);
}

export class DebugPanel {
  private readonly callbacks: DebugPanelCallbacks;
  private root: HTMLDivElement | null = null;
  private content: HTMLDivElement | null = null;
  private toggle: HTMLButtonElement | null = null;
  private seedInput: HTMLInputElement | null = null;
  private queueEl: HTMLDivElement | null = null;
  private autoButton: HTMLButtonElement | null = null;
  private readonly status: Partial<Record<StatusKey, HTMLSpanElement>> = {};
  private readonly speedButtons: HTMLButtonElement[] = [];
  private abort: AbortController | null = null;
  private refreshTimer: number | null = null;
  private expanded = true;
  private lastQueueKey = '';

  constructor(callbacks: DebugPanelCallbacks, access?: DebugPanelAccess) {
    this.callbacks = callbacks;
    // Same pure helper as Slot53App; missing access or non-local/non-preview never builds DOM
    if (!shouldShowDebugPanel(access?.hostname ?? null, access?.isPreview === true, access?.debugParam)) {
      return;
    }
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.build();
    this.refresh();
    this.refreshTimer = window.setInterval(() => this.refresh(), 250);
  }

  destroy(): void {
    if (this.refreshTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.refreshTimer);
    }
    this.refreshTimer = null;
    this.abort?.abort();
    this.abort = null;
    this.root?.remove();
    this.root = null;
    this.content = null;
    this.toggle = null;
    this.seedInput = null;
    this.queueEl = null;
    this.autoButton = null;
  }

  refresh(): void {
    if (!this.root) {
      return;
    }
    const snap = this.callbacks.getSnapshot();
    this.setStatus('state', snap.state);
    this.setStatus('balance', formatNumber(snap.balance));
    this.setStatus('bet', formatNumber(snap.bet));
    this.setStatus('seed', String(snap.seed));
    this.setStatus('free', snap.freeGameActive ? '進行中' : '—');
    this.setStatus('speed', SPEED_TIER_LABELS[snap.speedTier] ?? String(snap.speedTier));
    this.setStatus('auto', snap.autoActive ? '開啟' : '關閉');
    this.refreshQueue(snap.queue);
    this.refreshQuick(snap);
  }

  private build(): void {
    this.abort = new AbortController();
    const root = makeEl('div', ROOT_STYLE);
    const toggle = makeEl('button', TOGGLE_STYLE, 'Debug ▾');
    toggle.type = 'button';
    toggle.addEventListener('click', () => this.toggleExpanded(), { signal: this.abort.signal });
    const content = makeEl('div', CONTENT_STYLE);
    root.append(toggle, content);
    root.addEventListener('keydown', (event) => event.stopPropagation(), { signal: this.abort.signal });
    root.addEventListener('keyup', (event) => event.stopPropagation(), { signal: this.abort.signal });
    this.root = root;
    this.toggle = toggle;
    this.content = content;
    this.buildStatus(content);
    this.buildSeed(content);
    this.buildScenarios(content);
    this.buildCredits(content);
    this.buildQuick(content);
    document.body.appendChild(root);
  }

  private buildStatus(parent: HTMLElement): void {
    const section = this.addSection(parent, '狀態');
    for (const [key, label] of STATUS_ROWS) {
      const row = makeEl('div', `display:flex;justify-content:space-between;gap:8px;padding:1px 0;`);
      row.append(makeEl('span', `color:${COLORS.muted};`, label));
      const value = makeEl('span', `color:${COLORS.text};text-align:right;word-break:break-all;`, '—');
      this.status[key] = value;
      row.append(value);
      section.append(row);
    }
  }

  private buildSeed(parent: HTMLElement): void {
    const section = this.addSection(parent, '固定種子');
    const row = makeEl('div', ROW_STYLE);
    const input = makeEl('input', INPUT_STYLE);
    input.type = 'number';
    input.step = '1';
    input.placeholder = 'seed';
    input.value = String(this.callbacks.getSnapshot().seed);
    input.addEventListener('input', () => {
      input.style.borderColor = COLORS.border;
    }, { signal: this.abort!.signal });
    this.seedInput = input;
    row.append(input);
    const apply = this.addButton(row, '套用', () => this.applySeed());
    apply.style.flex = '0 0 auto';
    apply.title = '套用後從下一轉開始使用此種子';
    section.append(row);
  }

  private buildScenarios(parent: HTMLElement): void {
    const section = this.addSection(parent, '強制下一局情境（佇列）');
    section.append(makeEl('div', NOTE_STYLE, '依序套用於接下來每局；再觸發僅限免費局（可先排「觸發免費」再排「再觸發」）。'));
    const grid = makeEl('div', 'display:grid;grid-template-columns:1fr 1fr;gap:5px;');
    for (const item of SCENARIO_BUTTONS) {
      const btn = this.addButton(grid, item.label, () => {
        this.callbacks.queueScenario(item.id);
        this.refresh();
      });
      btn.title = item.title;
    }
    const queueRow = makeEl('div', 'display:flex;align-items:center;justify-content:space-between;margin-top:6px;');
    queueRow.append(makeEl('span', `color:${COLORS.muted};`, '佇列（點擊可移除）：'));
    const clearBtn = this.addButton(queueRow, '清空', () => {
      this.callbacks.clearScenarios();
      this.refresh();
    });
    clearBtn.style.flex = '0 0 auto';
    const queue = makeEl('div', QUEUE_STYLE);
    queue.addEventListener('click', (event) => this.onQueueClick(event), { signal: this.abort!.signal });
    this.queueEl = queue;
    section.append(grid, queueRow, queue);
  }

  private buildCredits(parent: HTMLElement): void {
    const section = this.addSection(parent, '加點');
    const row = makeEl('div', ROW_STYLE);
    for (const amount of [100, 1000, 10000]) {
      this.addButton(row, `+${formatNumber(amount)}`, () => this.callbacks.addCredits(amount));
    }
    section.append(row);
  }

  private buildQuick(parent: HTMLElement): void {
    const section = this.addSection(parent, '快速操作');
    const speedRow = makeEl('div', ROW_STYLE);
    for (let tier = 0; tier < SPEED_TIER_LABELS.length; tier += 1) {
      const value = tier as SpeedTier;
      const btn = this.addButton(speedRow, SPEED_TIER_LABELS[value], () => {
        this.callbacks.setSpeedTier(value);
        this.refresh();
      });
      this.speedButtons.push(btn);
    }
    const autoRow = makeEl('div', ROW_STYLE);
    this.autoButton = this.addButton(autoRow, '開啟自動', () => {
      this.callbacks.toggleAuto();
      this.refresh();
    });
    this.autoButton.title = '自動中可按此停止；非空閒狀態僅在自動中可操作';
    section.append(speedRow, autoRow);
  }

  private addSection(parent: HTMLElement, title: string): HTMLDivElement {
    const section = makeEl('div', SECTION_STYLE);
    section.append(makeEl('div', TITLE_STYLE, title));
    parent.append(section);
    return section;
  }

  private addButton(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
    const btn = makeEl('button', BUTTON_STYLE, text);
    btn.type = 'button';
    btn.addEventListener('click', onClick, { signal: this.abort!.signal });
    parent.append(btn);
    return btn;
  }

  private toggleExpanded(): void {
    if (!this.content || !this.toggle) {
      return;
    }
    this.expanded = !this.expanded;
    this.content.style.display = this.expanded ? 'block' : 'none';
    this.toggle.textContent = this.expanded ? 'Debug ▾' : 'Debug ▸';
  }

  private applySeed(): void {
    const input = this.seedInput;
    if (!input) {
      return;
    }
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.style.borderColor = '#F66';
      input.title = '請輸入有效數字';
      return;
    }
    input.style.borderColor = COLORS.border;
    input.title = '';
    const normalized = Math.trunc(value) >>> 0;
    input.value = String(normalized);
    this.callbacks.setSeed(normalized);
    this.refresh();
  }

  private onQueueClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    const raw = target?.dataset?.index;
    if (raw === undefined) {
      return;
    }
    const index = Number(raw);
    if (!Number.isInteger(index)) {
      return;
    }
    this.callbacks.removeScenario(index);
    this.refresh();
  }

  private setStatus(key: StatusKey, value: string): void {
    const el = this.status[key];
    if (el) {
      el.textContent = value;
    }
  }

  private refreshQueue(queue: readonly DebugScenario[]): void {
    const queueEl = this.queueEl;
    if (!queueEl) {
      return;
    }
    const key = queue.join(',');
    if (key === this.lastQueueKey) {
      return;
    }
    this.lastQueueKey = key;
    queueEl.textContent = '';
    if (queue.length === 0) {
      queueEl.append(makeEl('span', `color:${COLORS.muted};`, '（空）'));
      return;
    }
    queue.forEach((scenario, index) => {
      const item = makeEl('button', QUEUE_ITEM_STYLE, `${index + 1}. ${SCENARIO_LABELS[scenario]} ×`);
      item.type = 'button';
      item.dataset.index = String(index);
      item.title = '點擊移除此情境';
      queueEl.append(item);
    });
  }

  private refreshQuick(snap: DebugPanelSnapshot): void {
    for (let i = 0; i < this.speedButtons.length; i += 1) {
      this.styleActiveButton(this.speedButtons[i], i === snap.speedTier);
    }
    if (this.autoButton) {
      this.autoButton.textContent = snap.autoActive ? '停止自動' : '開啟自動';
      this.styleActiveButton(this.autoButton, snap.autoActive);
    }
  }

  private styleActiveButton(btn: HTMLButtonElement, active: boolean): void {
    btn.style.background = active ? COLORS.accent : COLORS.panel;
    btn.style.color = active ? '#1F1500' : COLORS.text;
    btn.style.borderColor = active ? COLORS.accent : COLORS.border;
  }
}
