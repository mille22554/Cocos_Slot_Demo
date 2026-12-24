// 共用配色（單一來源）：UI 色票與 11 種符號配色
import type { SymbolId } from './slot53Config';

export const THEME = {
  // 背景（扁平單色風）
  background: '#10162E',
  starColors: ['#9FB2DB', '#F4F7FF', '#DEB969'],

  // 面板與邊框
  panel: '#182040',
  panelAlt: '#182040',
  panelBorder: '#33406E',
  frameBg: '#10162E',
  frameBorder: '#DEB969',
  overlayPanel: '#182040',
  overlayPanelBorder: '#33406E',
  mask: '#000000',

  // 文字
  textPrimary: '#F4F7FF',
  textSecondary: '#9FB2DB',
  textMuted: '#6F82AD',
  accent: '#DEB969',
  accentText: '#1F1500',

  // 按鈕
  buttonFill: '#182040',
  buttonStroke: '#33406E',
  buttonText: '#F4F7FF',
  primaryButtonFill: '#DEB969',
  primaryButtonStroke: '#DEB969',
  primaryButtonText: '#1F1500',
  toggleOnFill: '#182040',
  toggleOnStroke: '#DEB969',
  toggleOffFill: '#182040',
  toggleOffStroke: '#33406E',
  disabledFill: '#131A32',
  disabledStroke: '#263052',
  disabledText: '#56617A',

  // 高亮與進度
  highlightBorder: '#DEB969',
  progressTrack: '#10162E',
  progressFill: '#DEB969',

  // 說明彈窗連線小圖
  lineCell: '#33406E',
  lineActive: '#DEB969',
};

export interface SymbolPalette {
  fill: string;
  border: string;
  text: string;
}

// 11 種符號配色（彼此可辨識；WILD／SCATTER／MONEY 邊框較醒目）
export const SYMBOL_COLORS: Record<SymbolId, SymbolPalette> = {
  PLANET: { fill: '#6C4CE0', border: '#A892FF', text: '#FFFFFF' },
  SHIP: { fill: '#2856C9', border: '#7FB0FF', text: '#FFFFFF' },
  ROVER: { fill: '#0D8A68', border: '#63E0C2', text: '#FFFFFF' },
  DRILL: { fill: '#D96A12', border: '#FFB067', text: '#FFFFFF' },
  CRYSTAL: { fill: '#0FA6C9', border: '#8BE7FF', text: '#FFFFFF' },
  GOLD: { fill: '#B98500', border: '#FFE07A', text: '#FFFFFF' },
  SILVER: { fill: '#7B8AA0', border: '#D2DCEB', text: '#FFFFFF' },
  COPPER: { fill: '#8A5433', border: '#D9A077', text: '#FFFFFF' },
  WILD: { fill: '#C2185B', border: '#FFE066', text: '#FFFFFF' },
  SCATTER: { fill: '#3B2FB5', border: '#5CE1FF', text: '#FFFFFF' },
  MONEY: { fill: '#1E7F3C', border: '#F5D34C', text: '#FFFFFF' },
};
