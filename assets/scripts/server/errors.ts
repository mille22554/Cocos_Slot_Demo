// 假後端自訂錯誤碼
export type Slot53ErrorCode =
  | 'INSUFFICIENT_BALANCE'
  | 'INVALID_BET'
  | 'INVALID_AMOUNT'
  | 'INVALID_DEBUG_SCENARIO';

export class Slot53Error extends Error {
  readonly code: Slot53ErrorCode;

  constructor(code: Slot53ErrorCode, message: string) {
    super(message);
    this.name = 'Slot53Error';
    this.code = code;
  }
}
