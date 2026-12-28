// 程序化音效控制（純邏輯、不依賴 cc）：節流、voice cap、開關保存、解鎖、停止清理
// 實際 WebAudio 合成在 slot53/Slot53Audio.ts；測試注入 clock / fake backend。

export type SoundId =
  | 'buttonClick'
  | 'confirm'
  | 'spinStart'
  | 'reelStop'
  | 'reelStopScatter'
  | 'reelQuickStop'
  | 'lineTick'
  | 'settlementTick'
  | 'coinArrive'
  | 'bigWin'
  | 'megaWin'
  | 'freeGameTrigger'
  | 'freeGameIntro'
  | 'goldDotArrive'
  | 'retriggerBanner'
  | 'multiplierUpgrade'
  | 'anticipationFinish';

export interface SoundSpec {
  cooldownMs: number;
  maxActive: number;
  durationMs: number;
  /** 關鍵單次音：不受同類 cooldown 限制，voice cap 不夠時優先清舊音，不誤吞 */
  critical?: boolean;
}

export const SOUND_SPECS: Record<SoundId, SoundSpec> = {
  buttonClick: { cooldownMs: 35, maxActive: 2, durationMs: 90 },
  confirm: { cooldownMs: 0, maxActive: 1, durationMs: 260, critical: true },
  spinStart: { cooldownMs: 0, maxActive: 1, durationMs: 420, critical: true },
  reelStop: { cooldownMs: 30, maxActive: 3, durationMs: 180 },
  reelStopScatter: { cooldownMs: 30, maxActive: 3, durationMs: 260 },
  reelQuickStop: { cooldownMs: 0, maxActive: 1, durationMs: 260, critical: true },
  lineTick: { cooldownMs: 55, maxActive: 1, durationMs: 45 },
  settlementTick: { cooldownMs: 65, maxActive: 1, durationMs: 45 },
  coinArrive: { cooldownMs: 25, maxActive: 4, durationMs: 160 },
  bigWin: { cooldownMs: 0, maxActive: 1, durationMs: 1200, critical: true },
  megaWin: { cooldownMs: 0, maxActive: 1, durationMs: 1500, critical: true },
  freeGameTrigger: { cooldownMs: 0, maxActive: 1, durationMs: 750, critical: true },
  freeGameIntro: { cooldownMs: 0, maxActive: 1, durationMs: 520, critical: true },
  goldDotArrive: { cooldownMs: 0, maxActive: 1, durationMs: 450, critical: true },
  retriggerBanner: { cooldownMs: 0, maxActive: 1, durationMs: 480, critical: true },
  multiplierUpgrade: { cooldownMs: 0, maxActive: 1, durationMs: 520, critical: true },
  anticipationFinish: { cooldownMs: 60, maxActive: 1, durationMs: 240 },
};

export const MAX_AUDIO_VOICES = 8;
export const STOP_FADE_MIN_MS = 5;
export const STOP_FADE_MAX_MS = 20;
export const DEFAULT_STOP_FADE_MS = 12;
export const QUICK_EVICT_FADE_MS = 10;
export const ANTICIPATION_VOICE_MS = 1400;

export interface SoundClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export const systemSoundClock: SoundClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms) as unknown as number,
  clearTimeout: (id) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>),
};

export interface AudioVoiceHandle {
  /** 以 5–20ms gain 斜坡歸零後停止並釋放節點 */
  stop(fadeMs: number): void;
}

export interface AudioSynthBackend {
  isAvailable(): boolean;
  play(sound: SoundId, onEnded: () => void): AudioVoiceHandle | null;
  startAnticipation(strong: boolean, onEnded: () => void): AudioVoiceHandle | null;
}

interface ActiveVoice {
  id: number;
  sound: SoundId | 'anticipation';
  critical: boolean;
  handle: AudioVoiceHandle;
  startedAt: number;
  timerId: number | null;
}

function clampFade(fadeMs: number): number {
  if (!Number.isFinite(fadeMs)) {
    return DEFAULT_STOP_FADE_MS;
  }
  return Math.max(STOP_FADE_MIN_MS, Math.min(STOP_FADE_MAX_MS, fadeMs));
}

export class Slot53AudioController {
  private enabled = true;
  private unlocked = false;
  private backgrounded = false;
  private confirmArmed = false;
  private voices = new Map<number, ActiveVoice>();
  private anticipationVoice: ActiveVoice | null = null;
  private anticipationKey = '';
  private nextVoiceId = 1;
  private cooldownUntil = new Map<SoundId, number>();
  private timerIds = new Set<number>();
  private readonly backend: AudioSynthBackend;
  private readonly clock: SoundClock;

  constructor(backend: AudioSynthBackend, clock: SoundClock = systemSoundClock, initialEnabled = true) {
    this.backend = backend;
    this.clock = clock;
    this.enabled = initialEnabled !== false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  isBackgrounded(): boolean {
    return this.backgrounded;
  }

  activeVoiceCount(): number {
    return this.voices.size;
  }

  pendingTimerCount(): number {
    return this.timerIds.size;
  }

  hasAnticipation(): boolean {
    return this.anticipationVoice !== null;
  }

  /** 初始讀取存檔（不播確認音） */
  setInitialEnabled(enabled: boolean): void {
    this.enabled = enabled !== false;
    if (!this.enabled) {
      this.confirmArmed = false;
      this.stopAll(DEFAULT_STOP_FADE_MS);
    }
  }

  /** 開關切換：切關立即停所有進行中／排程音；切開於解鎖後播確認音 */
  setEnabled(enabled: boolean): boolean {
    const on = enabled === true;
    if (this.enabled === on) {
      return false;
    }
    this.enabled = on;
    if (!on) {
      this.confirmArmed = false;
      this.stopAll(DEFAULT_STOP_FADE_MS);
      return true;
    }
    if (this.unlocked) {
      this.confirmArmed = false;
      this.play('confirm');
    } else {
      this.confirmArmed = true;
    }
    return true;
  }

  /** AudioContext 解鎖狀態（首次互動 resume 成功才 true）；解除解鎖時停掉所有既有音 */
  setUnlocked(unlocked: boolean): void {
    const next = unlocked === true;
    if (this.unlocked === next) {
      return;
    }
    this.unlocked = next;
    if (!next) {
      this.stopAll(DEFAULT_STOP_FADE_MS);
      return;
    }
    if (this.confirmArmed && this.enabled) {
      this.confirmArmed = false;
      this.play('confirm');
    }
  }

  /** visibilitychange：切背景停持續音，切回不補播 */
  setBackgrounded(backgrounded: boolean): void {
    const hidden = backgrounded === true;
    if (this.backgrounded === hidden) {
      return;
    }
    this.backgrounded = hidden;
    if (hidden) {
      this.stopAnticipation(DEFAULT_STOP_FADE_MS);
    }
  }

  private canPlay(): boolean {
    if (!this.enabled || !this.unlocked || this.backgrounded) {
      return false;
    }
    try {
      return this.backend.isAvailable();
    } catch {
      return false;
    }
  }

  /** 單次音播放：同類 cooldown + 同音／全域 voice cap；關鍵單次音不誤吞 */
  play(sound: SoundId): boolean {
    if (!this.canPlay()) {
      return false;
    }
    const spec = SOUND_SPECS[sound];
    const now = this.clock.now();
    const sameSound: ActiveVoice[] = [];
    for (const voice of this.voices.values()) {
      if (voice.sound === sound) {
        sameSound.push(voice);
      }
    }
    const critical = spec.critical === true;
    if (!critical) {
      const last = this.cooldownUntil.get(sound);
      if (last !== undefined && now - last < spec.cooldownMs) {
        return false;
      }
      if (sameSound.length >= spec.maxActive || this.voices.size >= MAX_AUDIO_VOICES) {
        return false;
      }
    } else {
      if (sameSound.length >= spec.maxActive) {
        this.terminateVoice(sameSound[0], QUICK_EVICT_FADE_MS);
      }
      if (this.voices.size >= MAX_AUDIO_VOICES) {
        const list = [...this.voices.values()].sort((a, b) => a.startedAt - b.startedAt);
        const victim = list.find((v) => !v.critical) ?? list[0];
        if (victim) {
          this.terminateVoice(victim, QUICK_EVICT_FADE_MS);
        }
      }
    }

    const id = this.nextVoiceId;
    this.nextVoiceId += 1;
    let handle: AudioVoiceHandle | null = null;
    try {
      handle = this.backend.play(sound, () => this.finishVoice(id));
    } catch {
      handle = null;
    }
    if (!handle) {
      return false;
    }
    const voice: ActiveVoice = {
      id,
      sound,
      critical,
      handle,
      startedAt: now,
      timerId: null,
    };
    this.voices.set(id, voice);
    voice.timerId = this.schedule(() => {
      const current = this.voices.get(id);
      if (!current) {
        return;
      }
      current.timerId = null;
      this.terminateVoice(current, DEFAULT_STOP_FADE_MS);
    }, spec.durationMs + 10);
    this.cooldownUntil.set(sound, now);
    return true;
  }

  /** 期待升調：同焦點／強階重複呼叫不重啟；新焦點或最後一欄強階再升 */
  startAnticipation(strong: boolean, focusKey: number | string = ''): boolean {
    if (!this.canPlay()) {
      return false;
    }
    const key = `${focusKey}:${strong ? 'strong' : 'normal'}`;
    if (this.anticipationVoice && this.anticipationKey === key) {
      return false;
    }
    if (this.anticipationVoice) {
      this.stopAnticipation(QUICK_EVICT_FADE_MS);
    }
    const id = this.nextVoiceId;
    this.nextVoiceId += 1;
    let handle: AudioVoiceHandle | null = null;
    try {
      handle = this.backend.startAnticipation(strong, () => this.finishAnticipationVoice(id));
    } catch {
      handle = null;
    }
    if (!handle) {
      return false;
    }
    const voice: ActiveVoice = {
      id,
      sound: 'anticipation',
      critical: false,
      handle,
      startedAt: this.clock.now(),
      timerId: null,
    };
    this.anticipationVoice = voice;
    this.anticipationKey = key;
    voice.timerId = this.schedule(() => {
      if (!this.anticipationVoice || this.anticipationVoice.id !== id) {
        return;
      }
      const current = this.anticipationVoice;
      this.anticipationVoice = null;
      this.anticipationKey = '';
      current.timerId = null;
      this.safeStop(current.handle, DEFAULT_STOP_FADE_MS);
    }, ANTICIPATION_VOICE_MS);
    return true;
  }

  /** 空檔熄音／急停只停期待音：取消期待 timer，5–20ms fade 後 stop/disconnect */
  stopAnticipation(fadeMs: number = DEFAULT_STOP_FADE_MS): boolean {
    const voice = this.anticipationVoice;
    if (!voice) {
      return false;
    }
    this.anticipationVoice = null;
    this.anticipationKey = '';
    this.clearTimer(voice.timerId);
    voice.timerId = null;
    this.safeStop(voice.handle, clampFade(fadeMs));
    return true;
  }

  /** 正常結束收尾：熄期待持續音＋短收尾音 */
  finishAnticipation(): boolean {
    const stopped = this.stopAnticipation(DEFAULT_STOP_FADE_MS);
    const tail = this.play('anticipationFinish');
    return stopped || tail;
  }

  /** 跳過／中斷／切關／進入背景等停止用：取消全部 timer/callback，逐一 gain 斜坡歸零再 stop/disconnect */
  stopAll(fadeMs: number = DEFAULT_STOP_FADE_MS): number {
    const fade = clampFade(fadeMs);
    let count = 0;
    for (const voice of [...this.voices.values()]) {
      this.terminateVoice(voice, fade);
      count += 1;
    }
    if (this.stopAnticipation(fade)) {
      count += 1;
    }
    for (const id of [...this.timerIds]) {
      this.clearTimer(id);
    }
    return count;
  }

  shutdown(): void {
    this.stopAll(DEFAULT_STOP_FADE_MS);
    this.unlocked = false;
    this.confirmArmed = false;
  }

  // ── 遊戲事件對應音效（由 Slot53App 既有演出入口旁路呼叫）──────────
  buttonClick(): boolean {
    return this.play('buttonClick');
  }

  spinStart(): boolean {
    return this.play('spinStart');
  }

  reelStop(hasScatter: boolean): boolean {
    return this.play(hasScatter ? 'reelStopScatter' : 'reelStop');
  }

  reelQuickStop(): boolean {
    return this.play('reelQuickStop');
  }

  lineCountTick(winValue: number): boolean {
    if (!(typeof winValue === 'number' && Number.isFinite(winValue) && winValue > 0)) {
      return false;
    }
    return this.play('lineTick');
  }

  settlementCountTick(totalWin: number): boolean {
    if (!(typeof totalWin === 'number' && Number.isFinite(totalWin) && totalWin > 0)) {
      return false;
    }
    return this.play('settlementTick');
  }

  coinArrive(): boolean {
    return this.play('coinArrive');
  }

  bigWin(mega: boolean): boolean {
    return this.play(mega ? 'megaWin' : 'bigWin');
  }

  freeGameTrigger(): boolean {
    return this.play('freeGameTrigger');
  }

  reelsStopped(freeTriggered: boolean): boolean {
    return freeTriggered ? this.freeGameTrigger() : false;
  }

  freeGameIntro(): boolean {
    return this.play('freeGameIntro');
  }

  goldDotArrive(): boolean {
    return this.play('goldDotArrive');
  }

  retriggerBanner(): boolean {
    return this.play('retriggerBanner');
  }

  multiplierUpgrade(): boolean {
    return this.play('multiplierUpgrade');
  }

  /** 回應到達零結果音效：刻意不播、不排程任何音 */
  onSpinResponse(): void {
    // no-op（防劇透：所有結果音效只在對應演出事件發生時觸發）
  }

  private finishVoice(id: number): void {
    const voice = this.voices.get(id);
    if (!voice) {
      return;
    }
    this.clearTimer(voice.timerId);
    voice.timerId = null;
    this.voices.delete(id);
  }

  private finishAnticipationVoice(id: number): void {
    const voice = this.anticipationVoice;
    if (!voice || voice.id !== id) {
      return;
    }
    this.clearTimer(voice.timerId);
    voice.timerId = null;
    this.anticipationVoice = null;
    this.anticipationKey = '';
  }

  private terminateVoice(voice: ActiveVoice, fadeMs: number): void {
    this.clearTimer(voice.timerId);
    voice.timerId = null;
    if (this.voices.get(voice.id) === voice) {
      this.voices.delete(voice.id);
    }
    this.safeStop(voice.handle, clampFade(fadeMs));
  }

  private safeStop(handle: AudioVoiceHandle, fadeMs: number): void {
    try {
      handle.stop(clampFade(fadeMs));
    } catch {
      // 停止失敗不中斷流程
    }
  }

  private schedule(callback: () => void, ms: number): number {
    const id = this.clock.setTimeout(() => {
      this.timerIds.delete(id);
      callback();
    }, ms);
    this.timerIds.add(id);
    return id;
  }

  private clearTimer(id: number | null): void {
    if (id === null || id === undefined) {
      return;
    }
    try {
      this.clock.clearTimeout(id);
    } catch {
      // ignore
    }
    this.timerIds.delete(id);
  }
}

// ── 開關保存：feature detect + try/catch + 記憶體降級；異常值預設開 ────────
export const SLOT53_SOUND_STORAGE_KEY = 'slot53.sound';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** 探測可用 localStorage；不可用／方法缺失／寫入失敗回 null（降級記憶體） */
export function detectStorage(candidate: StorageLike | null | undefined): StorageLike | null {
  if (!candidate || typeof candidate.getItem !== 'function' || typeof candidate.setItem !== 'function') {
    return null;
  }
  try {
    const probeKey = '__slot53_audio_probe__';
    candidate.setItem(probeKey, '1');
    const ok = candidate.getItem(probeKey) === '1';
    if (typeof candidate.removeItem === 'function') {
      candidate.removeItem(probeKey);
    }
    return ok ? candidate : null;
  } catch {
    return null;
  }
}

export class SoundPreferenceStore {
  private storage: StorageLike | null;
  private memory: string | null = null;

  constructor(storage: StorageLike | null | undefined) {
    this.storage = detectStorage(storage);
  }

  /** 只接受 '0'/'1'；其他（含 null、亂值）一律預設開 */
  read(): boolean {
    const raw = this.readRaw();
    return raw !== '0';
  }

  write(enabled: boolean): void {
    const value = enabled ? '1' : '0';
    this.memory = value;
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(SLOT53_SOUND_STORAGE_KEY, value);
    } catch {
      // 寫入失敗保留記憶體值（本次 session 仍有效）
    }
  }

  private readRaw(): string | null {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(SLOT53_SOUND_STORAGE_KEY);
        if (raw === '0' || raw === '1') {
          return raw;
        }
      } catch {
        // 讀取失敗改用記憶體
      }
    }
    return this.memory;
  }
}
