// 符號圖示資源庫：11 個 SpriteFrame 集中參照，SymbolView 由這裡取圖
import { _decorator, Component, SpriteFrame } from 'cc';
import type { SymbolId } from '../common/slot53Config';

const { ccclass, property } = _decorator;

@ccclass('SymbolLibrary')
export class SymbolLibrary extends Component {
  @property(SpriteFrame) planet: SpriteFrame | null = null;
  @property(SpriteFrame) ship: SpriteFrame | null = null;
  @property(SpriteFrame) rover: SpriteFrame | null = null;
  @property(SpriteFrame) drill: SpriteFrame | null = null;
  @property(SpriteFrame) crystal: SpriteFrame | null = null;
  @property(SpriteFrame) gold: SpriteFrame | null = null;
  @property(SpriteFrame) silver: SpriteFrame | null = null;
  @property(SpriteFrame) copper: SpriteFrame | null = null;
  @property(SpriteFrame) wild: SpriteFrame | null = null;
  @property(SpriteFrame) scatter: SpriteFrame | null = null;
  @property(SpriteFrame) money: SpriteFrame | null = null;

  getFrame(symbol: SymbolId): SpriteFrame | null {
    switch (symbol) {
      case 'PLANET':
        return this.planet;
      case 'SHIP':
        return this.ship;
      case 'ROVER':
        return this.rover;
      case 'DRILL':
        return this.drill;
      case 'CRYSTAL':
        return this.crystal;
      case 'GOLD':
        return this.gold;
      case 'SILVER':
        return this.silver;
      case 'COPPER':
        return this.copper;
      case 'WILD':
        return this.wild;
      case 'SCATTER':
        return this.scatter;
      case 'MONEY':
        return this.money;
      default:
        return null;
    }
  }
}
