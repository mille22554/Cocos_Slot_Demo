// 通用事件匯流排（純 TypeScript，不依賴 Cocos）
export type EventHandler<TPayload> = (payload: TPayload) => void;

export class EventBus<TEvents extends Record<string, unknown>> {
  private handlers: {
    [K in keyof TEvents]?: EventHandler<TEvents[K]>[];
  } = {};

  on<K extends keyof TEvents>(event: K, handler: EventHandler<TEvents[K]>): () => void {
    if (!this.handlers[event]) {
      this.handlers[event] = [];
    }
    const list = this.handlers[event] as EventHandler<TEvents[K]>[];
    list.push(handler);
    return () => this.off(event, handler);
  }

  off<K extends keyof TEvents>(event: K, handler: EventHandler<TEvents[K]>): void {
    const list = this.handlers[event];
    if (!list) {
      return;
    }
    const index = list.indexOf(handler);
    if (index >= 0) {
      list.splice(index, 1);
    }
  }

  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    const list = this.handlers[event];
    if (!list) {
      return;
    }
    for (const handler of [...list]) {
      handler(payload);
    }
  }

  clear(): void {
    this.handlers = {};
  }
}
