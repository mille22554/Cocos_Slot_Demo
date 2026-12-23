// 錢包：餘額只由假後端持有與加減
import { INITIAL_BALANCE } from '../common/slot53Config';
import { Slot53Error } from './errors';

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export class Wallet {
  private balance: number;

  constructor(initialBalance: number = INITIAL_BALANCE) {
    this.balance = roundMoney(initialBalance);
  }

  getBalance(): number {
    return this.balance;
  }

  canAfford(amount: number): boolean {
    return this.balance >= amount;
  }

  /** 扣款；餘額不足時丟出 INSUFFICIENT_BALANCE */
  debit(amount: number): void {
    if (amount < 0) {
      throw new Slot53Error('INVALID_AMOUNT', '扣款金額不可為負');
    }
    if (!this.canAfford(amount)) {
      throw new Slot53Error('INSUFFICIENT_BALANCE', '餘額不足');
    }
    this.balance = roundMoney(this.balance - amount);
  }

  /** 派彩入帳 */
  credit(amount: number): void {
    if (amount < 0) {
      throw new Slot53Error('INVALID_AMOUNT', '入帳金額不可為負');
    }
    this.balance = roundMoney(this.balance + amount);
  }

  /** 加點 */
  addCredits(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Slot53Error('INVALID_AMOUNT', '加點金額必須大於 0');
    }
    this.balance = roundMoney(this.balance + amount);
  }
}
