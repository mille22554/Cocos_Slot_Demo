// 程序化 WebAudio 音效服務（無外部音檔、無第三方音效庫）
// 首次互動才建立／恢復 AudioContext；解鎖前音效丟棄不排隊；存關延後建立。
import {
  Slot53AudioController,
  systemSoundClock,
  DEFAULT_STOP_FADE_MS,
  STOP_FADE_MAX_MS,
  STOP_FADE_MIN_MS,
} from '../common/slot53Audio';
import type { AudioSynthBackend, AudioVoiceHandle, SoundId } from '../common/slot53Audio';

export const MASTER_GAIN_CAP = 0.55;
const COMPRESSOR_THRESHOLD_DB = -18;
const COMPRESSOR_KNEE_DB = 20;
const COMPRESSOR_RATIO = 12;
const COMPRESSOR_ATTACK_S = 0.003;
const COMPRESSOR_RELEASE_S = 0.2;

interface SynthNote {
  osc: OscillatorNode;
  gain: GainNode;
  extra: AudioNode[];
  active: boolean;
}

interface ToneOptions {
  type?: OscillatorType;
  from: number;
  to?: number;
  start?: number;
  duration: number;
  gain: number;
  attack?: number;
}

type AddNote = (options: ToneOptions) => void;
type TrackNote = (osc: OscillatorNode, gain: GainNode, extra?: AudioNode[]) => SynthNote;

function addTone(ctx: AudioContext, master: GainNode, track: TrackNote, options: ToneOptions): void {
  const now = ctx.currentTime;
  const t0 = now + Math.max(0, options.start ?? 0);
  const duration = Math.max(0.02, options.duration);
  const osc = ctx.createOscillator();
  osc.type = options.type ?? 'sine';
  const from = Math.max(20, options.from);
  osc.frequency.setValueAtTime(from, t0);
  if (options.to !== undefined && options.to !== from) {
    try {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.to), t0 + duration);
    } catch {
      osc.frequency.setValueAtTime(Math.max(20, options.to), t0 + duration);
    }
  }
  const gain = ctx.createGain();
  const attack = Math.min(options.attack ?? 0.008, duration * 0.5);
  const peak = Math.max(0.0001, Math.min(0.22, options.gain));
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peak, t0 + attack);
  gain.gain.linearRampToValueAtTime(0.0001, t0 + duration);
  track(osc, gain);
  osc.connect(gain);
  gain.connect(master);
  try {
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  } catch {
    // 建立失敗不中斷流程
  }
}

function clampFadeSeconds(fadeMs: number): number {
  const clamped = Math.max(
    STOP_FADE_MIN_MS,
    Math.min(STOP_FADE_MAX_MS, Number.isFinite(fadeMs) ? fadeMs : DEFAULT_STOP_FADE_MS),
  );
  return clamped / 1000;
}

function buildVoice(
  ctx: AudioContext,
  master: GainNode,
  onEnded: () => void,
  build: (tools: { addTone: AddNote; addSustained: (strong: boolean) => void }) => void,
): AudioVoiceHandle {
  const notes: SynthNote[] = [];
  let ended = false;
  let remaining = 0;
  const finish = (): void => {
    if (ended) {
      return;
    }
    ended = true;
    try {
      onEnded();
    } catch {
      // ignore
    }
  };
  const track: TrackNote = (osc, gain, extra = []) => {
    const note: SynthNote = { osc, gain, extra, active: true };
    notes.push(note);
    remaining += 1;
    osc.onended = () => {
      if (!note.active) {
        return;
      }
      note.active = false;
      remaining -= 1;
      try {
        osc.disconnect();
      } catch {
        // ignore
      }
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
      for (const node of extra) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
      if (remaining <= 0) {
        finish();
      }
    };
    return note;
  };
  const add: AddNote = (options) => addTone(ctx, master, track, options);
  const addSustained = (strong: boolean): void => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = strong ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(strong ? 392 : 294, now);
    try {
      osc.frequency.exponentialRampToValueAtTime(strong ? 1568 : 880, now + (strong ? 0.95 : 1.05));
    } catch {
      osc.frequency.setValueAtTime(strong ? 1568 : 880, now + (strong ? 0.95 : 1.05));
    }
    const gain = ctx.createGain();
    const peak = strong ? 0.11 : 0.085;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.05);
    gain.gain.setValueAtTime(peak, now + 1.2);
    gain.gain.linearRampToValueAtTime(0.0001, now + 1.32);
    track(osc, gain);
    osc.connect(gain);
    gain.connect(master);
    try {
      osc.start(now);
      osc.stop(now + 1.34);
    } catch {
      // ignore
    }
  };
  build({ addTone: add, addSustained });

  return {
    stop(fadeMs: number): void {
      if (ended) {
        return;
      }
      const fade = clampFadeSeconds(fadeMs);
      const now = ctx.currentTime + 0.001;
      let activeCount = 0;
      for (const note of notes) {
        if (!note.active) {
          continue;
        }
        activeCount += 1;
        const param = note.gain.gain;
        try {
          const canceller = param as AudioParam & { cancelAndHoldAtTime?: (time: number) => void };
          if (typeof canceller.cancelAndHoldAtTime === 'function') {
            canceller.cancelAndHoldAtTime(now);
          } else {
            param.cancelScheduledValues(now);
          }
          param.linearRampToValueAtTime(0, now + fade);
        } catch {
          try {
            param.setValueAtTime(0, now + fade);
          } catch {
            // ignore
          }
        }
        try {
          note.osc.stop(now + fade);
        } catch {
          // ignore
        }
      }
      if (activeCount === 0) {
        finish();
      }
    },
  };
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const ctor = g.AudioContext ?? g.webkitAudioContext;
  return typeof ctor === 'function' ? ctor : null;
}

export class Slot53WebAudioSynth implements AudioSynthBackend {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  /** 只探測環境能力，不建立 AudioContext（存關／未互動時不建立） */
  isAvailable(): boolean {
    return this.ctx !== null || getAudioContextCtor() !== null;
  }

  /** 首次互動才呼叫：建立 master GainNode（上限）＋ DynamicsCompressor 限幅鏈 */
  ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) {
      return null;
    }
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.setValueAtTime(MASTER_GAIN_CAP, ctx.currentTime);
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(COMPRESSOR_THRESHOLD_DB, ctx.currentTime);
      compressor.knee.setValueAtTime(COMPRESSOR_KNEE_DB, ctx.currentTime);
      compressor.ratio.setValueAtTime(COMPRESSOR_RATIO, ctx.currentTime);
      compressor.attack.setValueAtTime(COMPRESSOR_ATTACK_S, ctx.currentTime);
      compressor.release.setValueAtTime(COMPRESSOR_RELEASE_S, ctx.currentTime);
      master.connect(compressor);
      compressor.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.compressor = compressor;
      return ctx;
    } catch {
      return null;
    }
  }

  play(sound: SoundId, onEnded: () => void): AudioVoiceHandle | null {
    const ctx = this.ensureContext();
    const master = this.master;
    if (!ctx || !master) {
      return null;
    }
    try {
      return buildVoice(ctx, master, onEnded, ({ addTone: add }) => {
        switch (sound) {
          case 'buttonClick':
            add({ type: 'triangle', from: 620, to: 840, duration: 0.055, gain: 0.11, attack: 0.004 });
            add({ type: 'sine', from: 1240, to: 1680, duration: 0.04, gain: 0.035, attack: 0.004 });
            break;
          case 'confirm':
            add({ type: 'sine', from: 660, duration: 0.09, gain: 0.12, attack: 0.006 });
            add({ type: 'sine', from: 990, start: 0.08, duration: 0.12, gain: 0.12, attack: 0.006 });
            break;
          case 'spinStart':
            add({ type: 'triangle', from: 180, to: 420, duration: 0.28, gain: 0.12, attack: 0.012 });
            add({ type: 'sawtooth', from: 90, to: 180, duration: 0.3, gain: 0.045, attack: 0.015 });
            break;
          case 'reelStop':
            add({ type: 'sine', from: 150, to: 74, duration: 0.11, gain: 0.16, attack: 0.004 });
            add({ type: 'square', from: 90, duration: 0.035, gain: 0.035, attack: 0.002 });
            break;
          case 'reelStopScatter':
            add({ type: 'sine', from: 520, to: 1040, duration: 0.16, gain: 0.11, attack: 0.006 });
            add({ type: 'triangle', from: 780, to: 1560, start: 0.04, duration: 0.12, gain: 0.055, attack: 0.006 });
            break;
          case 'reelQuickStop':
            add({ type: 'triangle', from: 122, to: 56, duration: 0.16, gain: 0.2, attack: 0.004 });
            add({ type: 'sine', from: 300, to: 120, start: 0.01, duration: 0.12, gain: 0.055, attack: 0.004 });
            break;
          case 'lineTick':
            add({ type: 'sine', from: 1180, duration: 0.035, gain: 0.048, attack: 0.003 });
            break;
          case 'settlementTick':
            add({ type: 'sine', from: 880, duration: 0.035, gain: 0.042, attack: 0.003 });
            break;
          case 'coinArrive':
            add({ type: 'sine', from: 1320, to: 1760, duration: 0.09, gain: 0.095, attack: 0.004 });
            add({ type: 'sine', from: 1760, start: 0.02, duration: 0.07, gain: 0.05, attack: 0.004 });
            break;
          case 'bigWin':
            [523, 659, 784, 1046].forEach((freq, i) => {
              add({ type: 'triangle', from: freq, start: i * 0.12, duration: 0.25, gain: 0.115, attack: 0.01 });
            });
            break;
          case 'megaWin':
            [523, 659, 784, 1046, 1318, 1568].forEach((freq, i) => {
              add({ type: 'triangle', from: freq, start: i * 0.1, duration: 0.3, gain: 0.12, attack: 0.01 });
            });
            break;
          case 'freeGameTrigger':
            add({ type: 'triangle', from: 392, to: 784, duration: 0.35, gain: 0.13, attack: 0.01 });
            add({ type: 'sine', from: 523, to: 1046, start: 0.12, duration: 0.28, gain: 0.095, attack: 0.01 });
            break;
          case 'freeGameIntro':
            add({ type: 'sine', from: 440, to: 660, duration: 0.18, gain: 0.1, attack: 0.008 });
            add({ type: 'triangle', from: 660, to: 880, start: 0.08, duration: 0.16, gain: 0.075, attack: 0.008 });
            break;
          case 'goldDotArrive':
            add({ type: 'sine', from: 920, to: 1380, duration: 0.13, gain: 0.1, attack: 0.005 });
            add({ type: 'sine', from: 1380, start: 0.06, duration: 0.07, gain: 0.05, attack: 0.004 });
            break;
          case 'retriggerBanner':
            add({ type: 'triangle', from: 740, to: 990, duration: 0.14, gain: 0.11, attack: 0.006 });
            add({ type: 'sine', from: 990, to: 1320, start: 0.09, duration: 0.16, gain: 0.08, attack: 0.006 });
            break;
          case 'multiplierUpgrade':
            [523, 659, 784, 1046].forEach((freq, i) => {
              add({ type: 'sine', from: freq, start: i * 0.08, duration: 0.16, gain: 0.1, attack: 0.006 });
            });
            break;
          case 'anticipationFinish':
            add({ type: 'sine', from: 660, to: 990, duration: 0.12, gain: 0.1, attack: 0.006 });
            add({ type: 'triangle', from: 990, start: 0.08, duration: 0.12, gain: 0.075, attack: 0.006 });
            break;
        }
      });
    } catch {
      return null;
    }
  }

  startAnticipation(strong: boolean, onEnded: () => void): AudioVoiceHandle | null {
    const ctx = this.ensureContext();
    const master = this.master;
    if (!ctx || !master) {
      return null;
    }
    try {
      return buildVoice(ctx, master, onEnded, ({ addSustained }) => addSustained(strong));
    } catch {
      return null;
    }
  }

  dispose(): void {
    try {
      const result = this.ctx?.close();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // ignore
    }
    this.ctx = null;
    this.master = null;
    this.compressor = null;
  }
}

export class Slot53AudioService {
  private synth = new Slot53WebAudioSynth();
  private controller = new Slot53AudioController(this.synth, systemSoundClock, true);
  private attached = false;
  private stateHooked = false;
  private resumeInFlight = false;
  private cleanupFns: (() => void)[] = [];

  setInitialEnabled(enabled: boolean): void {
    this.controller.setInitialEnabled(enabled);
  }

  setEnabled(enabled: boolean): void {
    this.controller.setEnabled(enabled);
    if (enabled) {
      // 切開的按鈕點擊本身是 user gesture：建立／恢復 context，成功解鎖後播確認音
      this.onUserGesture();
    }
  }

  onUserGesture(): void {
    if (!this.controller.isEnabled()) {
      return;
    }
    const ctx = this.synth.ensureContext();
    if (!ctx) {
      return;
    }
    if (!this.stateHooked) {
      this.stateHooked = true;
      try {
        ctx.onstatechange = () => {
          this.controller.setUnlocked(ctx.state === 'running');
        };
      } catch {
        // ignore
      }
    }
    if (ctx.state === 'running') {
      this.controller.setUnlocked(true);
      return;
    }
    if (this.resumeInFlight) {
      return;
    }
    this.resumeInFlight = true;
    try {
      const result = ctx.resume();
      if (result && typeof (result as Promise<void>).then === 'function') {
        (result as Promise<void>)
          .then(() => {
            this.resumeInFlight = false;
            if ((ctx.state as string) === 'running') {
              this.controller.setUnlocked(true);
            }
          })
          .catch(() => {
            this.resumeInFlight = false;
          });
      } else {
        this.resumeInFlight = false;
        if ((ctx.state as string) === 'running') {
          this.controller.setUnlocked(true);
        }
      }
    } catch {
      this.resumeInFlight = false;
    }
  }

  attachLifecycle(): void {
    if (this.attached) {
      return;
    }
    this.attached = true;
    const g = globalThis as unknown as {
      window?: {
        addEventListener?: (type: string, listener: () => void, capture?: boolean) => void;
        removeEventListener?: (type: string, listener: () => void, capture?: boolean) => void;
      };
      document?: {
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
        visibilityState?: string;
        hidden?: boolean;
      };
    };
    const win = g.window ?? (g as unknown as typeof g.window);
    if (win && typeof win.addEventListener === 'function') {
      const gesture = (): void => this.onUserGesture();
      try {
        win.addEventListener('pointerdown', gesture, true);
        win.addEventListener('keydown', gesture, true);
        win.addEventListener('touchstart', gesture, true);
      } catch {
        // ignore
      }
      this.cleanupFns.push(() => {
        try {
          win.removeEventListener?.('pointerdown', gesture, true);
          win.removeEventListener?.('keydown', gesture, true);
          win.removeEventListener?.('touchstart', gesture, true);
        } catch {
          // ignore
        }
      });
    }
    const doc = g.document;
    if (doc && typeof doc.addEventListener === 'function') {
      const onVisibility = (): void => {
        const hidden = doc.visibilityState === 'hidden' || doc.hidden === true;
        this.controller.setBackgrounded(hidden);
      };
      try {
        doc.addEventListener('visibilitychange', onVisibility);
      } catch {
        // ignore
      }
      this.cleanupFns.push(() => {
        try {
          doc.removeEventListener?.('visibilitychange', onVisibility);
        } catch {
          // ignore
        }
      });
      try {
        if (doc.visibilityState === 'hidden' || doc.hidden === true) {
          this.controller.setBackgrounded(true);
        }
      } catch {
        // ignore
      }
    }
  }

  dispose(): void {
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    this.cleanupFns = [];
    this.attached = false;
    this.stateHooked = false;
    this.resumeInFlight = false;
    this.controller.shutdown();
    this.synth.dispose();
  }

  buttonClick(): boolean {
    this.onUserGesture();
    return this.controller.buttonClick();
  }

  spinStart(): boolean {
    return this.controller.spinStart();
  }

  reelStop(hasScatter: boolean): boolean {
    return this.controller.reelStop(hasScatter);
  }

  reelQuickStop(): boolean {
    return this.controller.reelQuickStop();
  }

  startAnticipation(strong: boolean, focusKey?: number | string): boolean {
    return this.controller.startAnticipation(strong, focusKey);
  }

  stopAnticipation(): boolean {
    return this.controller.stopAnticipation();
  }

  finishAnticipation(): boolean {
    return this.controller.finishAnticipation();
  }

  lineCountTick(winValue: number): boolean {
    return this.controller.lineCountTick(winValue);
  }

  settlementCountTick(totalWin: number): boolean {
    return this.controller.settlementCountTick(totalWin);
  }

  coinArrive(): boolean {
    return this.controller.coinArrive();
  }

  bigWin(mega: boolean): boolean {
    return this.controller.bigWin(mega);
  }

  freeGameTrigger(): boolean {
    return this.controller.freeGameTrigger();
  }

  reelsStopped(freeTriggered: boolean): boolean {
    return this.controller.reelsStopped(freeTriggered);
  }

  freeGameIntro(): boolean {
    return this.controller.freeGameIntro();
  }

  goldDotArrive(): boolean {
    return this.controller.goldDotArrive();
  }

  retriggerBanner(): boolean {
    return this.controller.retriggerBanner();
  }

  multiplierUpgrade(): boolean {
    return this.controller.multiplierUpgrade();
  }

  onSpinResponse(): void {
    this.controller.onSpinResponse();
  }

  stopAll(): number {
    return this.controller.stopAll();
  }
}
