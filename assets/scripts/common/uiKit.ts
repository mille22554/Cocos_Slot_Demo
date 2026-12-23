// 共用 UI 小工具（程式生成節點、標籤、圓角面板、按鈕、數字格式）
import { Button, Color, Label, Layers, Node, UITransform } from 'cc';
import type { Graphics } from 'cc';
import { THEME } from './theme';

export const UI_LAYER = Layers.Enum.UI_2D;

/** 解析 #RRGGBB 或 #RRGGBBAA 色碼為 Cocos Color（alpha 可再覆寫） */
export function hexColor(hex: string, alpha = 255): Color {
  let value = hex.startsWith('#') ? hex.slice(1) : hex;
  let finalAlpha = alpha;
  if (value.length === 8) {
    const embeddedAlpha = parseInt(value.slice(6, 8), 16);
    value = value.slice(0, 6);
    finalAlpha = Math.round((alpha * embeddedAlpha) / 255);
  }
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return new Color(r, g, b, finalAlpha);
}

/** 建立帶 UITransform 的 UI 節點（layer 一律設為 UI_2D） */
export function createUiNode(
  name: string,
  parent: Node | null,
  width: number,
  height: number,
  x = 0,
  y = 0,
): Node {
  const node = new Node(name);
  node.layer = UI_LAYER;
  const transform = node.addComponent(UITransform);
  transform.setContentSize(width, height);
  transform.setAnchorPoint(0.5, 0.5);
  if (parent) {
    parent.addChild(node);
  }
  node.setPosition(x, y, 0);
  return node;
}

/** 在 Graphics 上畫圓角矩形（填色 + 選用描邊） */
export function drawRoundRect(
  graphics: Graphics,
  width: number,
  height: number,
  radius: number,
  fill: string | Color,
  stroke?: string | Color,
  strokeWidth = 2,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  graphics.clear();
  graphics.fillColor = typeof fill === 'string' ? hexColor(fill) : fill;
  graphics.roundRect(-width / 2, -height / 2, width, height, r);
  graphics.fill();
  if (stroke) {
    graphics.lineWidth = strokeWidth;
    graphics.strokeColor = typeof stroke === 'string' ? hexColor(stroke) : stroke;
    graphics.roundRect(-width / 2, -height / 2, width, height, r);
    graphics.stroke();
  }
}

export function createPanel(
  parent: Node,
  name: string,
  width: number,
  height: number,
  x: number,
  y: number,
  fill: string,
  stroke?: string,
  radius = 16,
  strokeWidth = 2,
): { node: Node; graphics: Graphics } {
  const node = createUiNode(name, parent, width, height, x, y);
  const graphics = node.addComponent(Graphics);
  drawRoundRect(graphics, width, height, radius, fill, stroke, strokeWidth);
  return { node, graphics };
}

export interface LabelOptions {
  fontSize?: number;
  lineHeight?: number;
  color?: string;
  alpha?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'center' | 'bottom';
  wrap?: boolean;
  shrink?: boolean;
  name?: string;
}

export function createLabel(parent: Node, text: string, options: LabelOptions = {}): Label {
  const fontSize = options.fontSize ?? 20;
  const lineHeight = options.lineHeight ?? fontSize + 4;
  const width = options.width ?? 200;
  const height = options.height ?? lineHeight + 2;
  const node = createUiNode(options.name ?? 'Label', parent, width, height, options.x ?? 0, options.y ?? 0);
  const label = node.addComponent(Label);
  label.string = text;
  label.fontSize = fontSize;
  label.lineHeight = lineHeight;
  label.color = hexColor(options.color ?? THEME.textPrimary, options.alpha ?? 255);
  label.overflow = options.shrink === false ? Label.Overflow.NONE : Label.Overflow.SHRINK;
  label.enableWrapText = options.wrap ?? false;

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
  return label;
}

export interface ButtonOptions {
  name: string;
  text: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  fontSize?: number;
  fill?: string;
  stroke?: string;
  textColor?: string;
  radius?: number;
  strokeWidth?: number;
  onClick?: () => void;
}

export interface ButtonHandle {
  node: Node;
  label: Label;
  button: Button;
  setText(text: string): void;
  setColors(fill: string, stroke: string, textColor?: string): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
}

export function createButton(parent: Node, options: ButtonOptions): ButtonHandle {
  const width = options.width;
  const height = options.height;
  const node = createUiNode(options.name, parent, width, height, options.x ?? 0, options.y ?? 0);
  const graphics = node.addComponent(Graphics);
  const label = createLabel(node, options.text, {
    fontSize: options.fontSize ?? 22,
    lineHeight: (options.fontSize ?? 22) + 4,
    color: options.textColor ?? THEME.buttonText,
    width: width - 12,
    height: height - 8,
    x: 0,
    y: 0,
    align: 'center',
    valign: 'center',
    shrink: true,
  });

  const button = node.addComponent(Button);
  button.transition = Button.Transition.SCALE;
  button.zoomScale = 1.06;
  button.duration = 0.08;
  button.target = node;

  const radius = options.radius ?? 16;
  const strokeWidth = options.strokeWidth ?? 2;
  let currentFill = options.fill ?? THEME.buttonFill;
  let currentStroke = options.stroke ?? THEME.buttonStroke;
  let currentTextColor = options.textColor ?? THEME.buttonText;
  let enabled = true;

  const redraw = (): void => {
    drawRoundRect(
      graphics,
      width,
      height,
      radius,
      enabled ? currentFill : THEME.disabledFill,
      enabled ? currentStroke : THEME.disabledStroke,
      strokeWidth,
    );
    label.color = hexColor(enabled ? currentTextColor : THEME.disabledText);
  };
  redraw();

  if (options.onClick) {
    const onClick = options.onClick;
    node.on(Button.EventType.CLICK, () => {
      if (enabled) {
        onClick();
      }
    });
  }

  return {
    node,
    label,
    button,
    setText(text: string): void {
      label.string = text;
    },
    setColors(fill: string, stroke: string, textColor?: string): void {
      currentFill = fill;
      currentStroke = stroke;
      if (textColor !== undefined) {
        currentTextColor = textColor;
      }
      redraw();
    },
    setEnabled(next: boolean): void {
      enabled = next;
      button.interactable = next;
      redraw();
    },
    isEnabled(): boolean {
      return enabled;
    },
  };
}

/** 千分位數字格式（最多兩位小數） */
export function formatAmount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const text = String(rounded);
  const negative = text.startsWith('-');
  const body = negative ? text.slice(1) : text;
  const parts = body.split('.');
  const withCommas = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const joined = parts.length > 1 ? `${withCommas}.${parts[1]}` : withCommas;
  return negative ? `-${joined}` : joined;
}
