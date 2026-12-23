// 可種子化隨機數（mulberry32）；不依賴任何引擎 API

export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** 回傳 [0, 1) 的浮點數 */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** 回傳 [0, maxExclusive) 的整數 */
  nextInt(maxExclusive: number): number {
    return Math.floor(this.next() * maxExclusive);
  }

  /** 依權重抽一個項目（權重需為正數） */
  pickWeighted<T>(items: readonly T[], weightOf: (item: T) => number): T {
    let total = 0;
    for (const item of items) {
      total += weightOf(item);
    }
    let roll = this.next() * total;
    for (const item of items) {
      roll -= weightOf(item);
      if (roll < 0) {
        return item;
      }
    }
    return items[items.length - 1];
  }
}

/** 建立預設種子（Date.now()） */
export function defaultSeed(): number {
  return Date.now() >>> 0;
}
