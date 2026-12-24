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
