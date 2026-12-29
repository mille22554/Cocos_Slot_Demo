// 純數字格式化（不依賴 cc，可供 node 測試直接匯入）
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

/** 整數金額格式（千分位、無小數；非法值顯示 0） */
export function formatIntegerAmount(value: number): string {
  const rounded = Number.isFinite(value) ? Math.round(value) : 0;
  const negative = rounded < 0;
  const body = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return negative ? `-${body}` : body;
}

/**
 * count-up 整數跳動值：中間影格往下取整（不顯示小數）；
 * progress 抵達 1 時直接回傳終值（避免浮點誤差被捨去成終值−1）。
 */
export function countUpIntegerValue(from: number, to: number, progress: number): number {
  const start = Number.isFinite(from) ? from : 0;
  const end = Number.isFinite(to) ? to : 0;
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  if (p >= 1) {
    return Math.round(end);
  }
  if (p <= 0) {
    return Math.floor(start);
  }
  return Math.floor(start + (end - start) * p);
}
