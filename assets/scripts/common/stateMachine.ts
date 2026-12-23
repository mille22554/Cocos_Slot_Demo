// 通用狀態機基底（純 TypeScript，不依賴 Cocos）
export type StateChangeListener<TState extends string> = (
  next: TState,
  previous: TState | null,
) => void;

export interface StateMachineConfig<TState extends string> {
  initial: TState;
  // 允許的轉移表；未設定時不限制
  transitions?: Partial<Record<TState, readonly TState[]>>;
  onEnter?: Partial<Record<TState, (previous: TState | null) => void>>;
  onExit?: Partial<Record<TState, (next: TState) => void>>;
}

export class StateMachine<TState extends string> {
  private state: TState;
  private readonly config: StateMachineConfig<TState>;
  private readonly listeners: StateChangeListener<TState>[] = [];

  constructor(config: StateMachineConfig<TState>) {
    this.config = config;
    this.state = config.initial;
  }

  getState(): TState {
    return this.state;
  }

  is(state: TState): boolean {
    return this.state === state;
  }

  canTransition(next: TState): boolean {
    if (!this.config.transitions) {
      return true;
    }
    const allowed = this.config.transitions[this.state];
    return !allowed || allowed.includes(next);
  }

  /** 轉移狀態；不允許的轉移回傳 false 且不變更狀態 */
  transition(next: TState): boolean {
    if (!this.canTransition(next)) {
      return false;
    }
    const previous = this.state;
    if (previous === next) {
      return true;
    }
    this.config.onExit?.[previous]?.(next);
    this.state = next;
    this.config.onEnter?.[next]?.(previous);
    for (const listener of this.listeners) {
      listener(next, previous);
    }
    return true;
  }

  onChange(listener: StateChangeListener<TState>): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) {
        this.listeners.splice(index, 1);
      }
    };
  }
}
