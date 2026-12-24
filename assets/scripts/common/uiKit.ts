// 共用純工具：色碼解析與數字格式化（UI 節點改由 prefab 組裝，不再程式生成）
import { Color } from 'cc';
import { formatAmount } from './format';

export { formatAmount };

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
