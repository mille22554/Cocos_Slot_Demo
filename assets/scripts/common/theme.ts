// 共用配色（單一來源）：UI 色票與 11 種符號配色
import type { SymbolId } from './slot53Config';

export const THEME = {
  // 背景
  background: '#050917',
  starColors: ['#FFFFFF', '#BFD7FF', '#FFE9B0', '#9FB8FF'],

  // 面板與邊框
  panel: '#0E1633',
  panelAlt: '#111C40',
  panelBorder: '#2A3A6B',
  frameBg: '#0A1230',
  frameBorder: '#E0B64A',
  overlayPanel: '#0C1430',
  overlayPanelBorder: '#455CA0',
  mask: '#000000',

  // 文字
  textPrimary: '#F4F7FF',
  textSecondary: '#9FB2DB',
  textMuted: '#6F82AD',
  accent: '#FFD166',
  accentText: '#1A1300',

  // 按鈕
  buttonFill: '#1B2A5C',
  buttonStroke: '#3E58A8',
  buttonText: '#F4F7FF',
  primaryButtonFill: '#E0A526',
  primaryButtonStroke: '#FFE08A',
  primaryButtonText: '#1F1500',
  toggleOnFill: '#1F6F4A',
  toggleOnStroke: '#4FE09A',
  toggleOffFill: '#1B2A5C',
  toggleOffStroke: '#3E58A8',
  disabledFill: '#151B2D',
  disabledStroke: '#262F48',
  disabledText: '#56617A',

  // 高亮與進度
  highlightBorder: '#FFE066',
  progressTrack: '#1A2548',
  progressFill: '#4FE09A',

  // 說明彈窗連線小圖
  lineCell: '#1D2B5A',
  lineActive: '#FFD166',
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
