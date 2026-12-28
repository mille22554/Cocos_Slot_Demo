// 程序化音效純邏輯測試：節流、voice cap、開關降級、未解鎖、停止清理、防劇透時機（注入 clock）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AUDIO_VOICES,
  SLOT53_SOUND_STORAGE_KEY,
  Slot53AudioController,
  SoundPreferenceStore,
  detectStorage,
  STOP_FADE_MAX_MS,
  STOP_FADE_MIN_MS,
} from '../assets/scripts/common/slot53Audio';
import type { AudioSynthBackend, AudioVoiceHandle, SoundClock, SoundId } from '../assets/scripts/common/slot53Audio';

class FakeClock implements SoundClock {
  time = 0;
  private nextId = 1;
  private timers = new Map<number, { at: number; fn: () => void }>();

  now(): number {
    return this.time;
  }

  setTimeout(fn: () => void, ms: number): number {
    const id = this.nextId;
    this.nextId += 1;
    this.timers.set(id, { at: this.time + Math.max(0, ms), fn });
    return id;
  }

  clearTimeout(id: number): void {
    this.timers.delete(id);
  }

  advance(ms: number): void {
    const target = this.time + Math.max(0, ms);
    let guard = 0;
    while (true) {
      let bestId: number | null = null;
      let bestAt = Number.POSITIVE_INFINITY;
      for (const [id, timer] of this.timers) {
        if (timer.at <= target && timer.at < bestAt) {
          bestAt = timer.at;
          bestId = id;
        }
      }
      if (bestId === null) {
        break;
      }
      const timer = this.timers.get(bestId);
      if (!timer) {
        break;
      }
      this.timers.delete(bestId);
      this.time = Math.max(this.time, timer.at);
      timer.fn();
      guard += 1;
      if (guard > 10000) {
        throw new Error('FakeClock guard');
      }
    }
    this.time = target;
  }

  pendingCount(): number {
    return this.timers.size;
  }
}

interface FakeVoice {
  sound: SoundId | 'anticipation';
  strong?: boolean;
  stops: number[];
  onEnded: () => void;
}

class FakeBackend implements AudioSynthBackend {
  available = true;
  log: { sound: SoundId | 'anticipation'; at: number; strong?: boolean }[] = [];
  voices: FakeVoice[] = [];
  private clock: FakeClock;

  constructor(clock: FakeClock) {
    this.clock = clock;
  }

  isAvailable(): boolean {
    return this.available;
  }

  private makeHandle(voice: FakeVoice): AudioVoiceHandle {
    return {
      stop: (fadeMs: number) => {
        voice.stops.push(fadeMs);
      },
    };
  }

  play(sound: SoundId, onEnded: () => void): AudioVoiceHandle | null {
    if (!this.available) {
      return null;
    }
    this.log.push({ sound, at: this.clock.now() });
    const voice: FakeVoice = { sound, stops: [], onEnded };
    this.voices.push(voice);
    return this.makeHandle(voice);
  }

  startAnticipation(strong: boolean, onEnded: () => void): AudioVoiceHandle | null {
    if (!this.available) {
      return null;
    }
    this.log.push({ sound: 'anticipation', at: this.clock.now(), strong });
    const voice: FakeVoice = { sound: 'anticipation', strong, stops: [], onEnded };
    this.voices.push(voice);
    return this.makeHandle(voice);
  }

  lastVoice(): FakeVoice | null {
    return this.voices.length > 0 ? this.voices[this.voices.length - 1] : null;
  }
}

function makeController(initialEnabled = true): {
  clock: FakeClock;
  backend: FakeBackend;
  ctrl: Slot53AudioController;
} {
  const clock = new FakeClock();
  const backend = new FakeBackend(clock);
  const ctrl = new Slot53AudioController(backend, clock, initialEnabled);
  return { clock, backend, ctrl };
}

test('開關保存：localStorage feature detect + try/catch 記憶體降級、異常值預設開、key 不撞既有', () => {
  assert.equal(SLOT53_SOUND_STORAGE_KEY, 'slot53.sound');
  assert.notEqual(SLOT53_SOUND_STORAGE_KEY, 'slot53.speed');

  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
  const store = new SoundPreferenceStore(detectStorage(storage));
  assert.equal(store.read(), true, '未存過預設開');
  store.write(false);
  assert.equal(map.get('slot53.sound'), '0');
  assert.equal(store.read(), false);
  store.write(true);
  assert.equal(store.read(), true);
  assert.equal(map.get('slot53.sound'), '1');
  for (const invalid of ['', 'abc', '2', 'true', '01']) {
    map.set('slot53.sound', invalid);
    assert.equal(store.read(), true, `異常值 ${JSON.stringify(invalid)} 預設開`);
  }
  map.set('slot53.sound', '0');
  assert.equal(store.read(), false);

  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(detectStorage(throwing), null);
  const memoryStore = new SoundPreferenceStore(throwing);
  assert.equal(memoryStore.read(), true);
  memoryStore.write(false);
  assert.equal(memoryStore.read(), false, 'localStorage 失敗時降級記憶體');
  memoryStore.write(true);
  assert.equal(memoryStore.read(), true);
  assert.equal(detectStorage({} as never), null, '缺方法時 feature detect 失敗降級');
  assert.equal(new SoundPreferenceStore(null).read(), true);
});

test('節流與 0 贏分靜音：同類 cooldown、voice 到期後可再播', () => {
  const { clock, backend, ctrl } = makeController();
  ctrl.setUnlocked(true);
  assert.equal(ctrl.lineCountTick(100), true);
  assert.equal(ctrl.lineCountTick(100), false, 'lineTick cooldown 內不重播');
  clock.advance(54);
  assert.equal(ctrl.lineCountTick(100), false);
  clock.advance(1);
  assert.equal(ctrl.lineCountTick(100), true, 'cooldown 過後可再播');
  assert.equal(ctrl.lineCountTick(0), false, '0 贏分靜音');
  assert.equal(ctrl.lineCountTick(-10), false);
  assert.equal(ctrl.settlementCountTick(0), false, '結算 0 靜音');
  const before = backend.log.length;
  assert.equal(ctrl.settlementCountTick(88), true);
  assert.equal(ctrl.settlementCountTick(88), false);
  clock.advance(64);
  assert.equal(ctrl.settlementCountTick(88), false);
  clock.advance(1);
  assert.equal(ctrl.settlementCountTick(88), true);
  assert.equal(ctrl.lineCountTick(0), false);
  assert.equal(backend.log.length, before + 2);
});

test('voice cap：同音上限、全域上限；關鍵單次音不被吞', () => {
  // 同音 maxActive：coinArrive 上限 4
  {
    const { clock, ctrl } = makeController();
    ctrl.setUnlocked(true);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(ctrl.coinArrive(), true, `第 ${i + 1} 顆星幣抵達音`);
      clock.advance(25);
    }
    assert.equal(ctrl.coinArrive(), false, '第 5 顆超過同音上限被擋');
    assert.equal(ctrl.activeVoiceCount(), 4);
  }
  // 全域上限 + 關鍵音不誤吞
  {
    const { clock, backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    const fillers: SoundId[] = [
      'confirm',
      'spinStart',
      'reelQuickStop',
      'bigWin',
      'megaWin',
      'freeGameTrigger',
      'freeGameIntro',
      'goldDotArrive',
    ];
    for (const sound of fillers) {
      assert.equal(ctrl.play(sound), true);
    }
    assert.equal(ctrl.activeVoiceCount(), MAX_AUDIO_VOICES);
    const before = backend.log.length;
    assert.equal(ctrl.settlementCountTick(100), false, '達 voice cap 非關鍵音被擋');
    assert.equal(backend.log.length, before);
    assert.equal(ctrl.retriggerBanner(), true, '關鍵單次音不被 voice cap 吞掉');
    assert.equal(ctrl.activeVoiceCount(), MAX_AUDIO_VOICES, '清舊音後仍守 cap');
    assert.equal(backend.log.length, before + 1);
    const evicted = backend.voices[0];
    assert.equal(evicted.sound, 'confirm');
    assert.equal(evicted.stops.length, 1);
    assert.ok(
      evicted.stops[0] >= STOP_FADE_MIN_MS && evicted.stops[0] <= STOP_FADE_MAX_MS,
      '被清舊音以 5–20ms 斜坡停止',
    );
  }
  // 關鍵同音重複觸發：不被同音 maxActive 吞掉（清舊播新）
  {
    const { backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    assert.equal(ctrl.freeGameIntro(), true);
    assert.equal(ctrl.freeGameIntro(), true, '關鍵同音第二次仍播');
    assert.equal(backend.log.filter((l) => l.sound === 'freeGameIntro').length, 2);
    assert.equal(ctrl.activeVoiceCount(), 1);
    assert.ok(backend.voices[0].stops[0] >= STOP_FADE_MIN_MS);
  }
});

test('未解鎖：音效丟棄不排隊；解鎖後不補播舊音；切開解鎖播確認音', () => {
  const { clock, backend, ctrl } = makeController();
  assert.equal(ctrl.spinStart(), false);
  assert.equal(ctrl.buttonClick(), false);
  assert.equal(ctrl.lineCountTick(50), false);
  assert.equal(ctrl.freeGameTrigger(), false);
  assert.equal(backend.log.length, 0, '解鎖前不建立聲音');
  assert.equal(clock.pendingCount(), 0, '解鎖前不排隊 timer');
  ctrl.setUnlocked(true);
  assert.equal(backend.log.length, 0, '解鎖不補播舊音效');
  assert.equal(clock.pendingCount(), 0);
  assert.equal(ctrl.spinStart(), true);
  assert.equal(backend.log.length, 1);

  // 已解鎖時切開：立即播確認音一次
  const second = makeController();
  second.ctrl.setUnlocked(true);
  assert.equal(second.ctrl.setEnabled(false), true);
  assert.equal(second.ctrl.setEnabled(true), true, '切開成功');
  assert.equal(second.backend.log.filter((l) => l.sound === 'confirm').length, 1, '已解鎖切開播一次確認音');

  // 未解鎖時切開：解鎖後才播確認音一次；重複切開（已開啟）不誤播
  const third = makeController();
  assert.equal(third.ctrl.setEnabled(false), true);
  assert.equal(third.ctrl.setEnabled(true), true);
  assert.equal(third.backend.log.filter((l) => l.sound === 'confirm').length, 0, '未解鎖不先播');
  third.ctrl.setUnlocked(true);
  assert.equal(third.backend.log.filter((l) => l.sound === 'confirm').length, 1, '未解鎖切開解鎖後播確認音');
  third.backend.log.length = 0;
  third.ctrl.setEnabled(true); // 已開啟，不重複確認
  assert.equal(third.backend.log.filter((l) => l.sound === 'confirm').length, 0, '重複切開不誤播確認音');
});

test('無 AudioContext 環境／backend 不可用：no-op 不丟錯、不建立 timer', () => {
  const { clock, backend, ctrl } = makeController();
  backend.available = false;
  ctrl.setUnlocked(true);
  assert.equal(ctrl.buttonClick(), false);
  assert.equal(ctrl.spinStart(), false);
  assert.equal(ctrl.lineCountTick(10), false);
  assert.equal(ctrl.goldDotArrive(), false);
  assert.equal(ctrl.startAnticipation(false, 1), false);
  assert.equal(clock.pendingCount(), 0);
  assert.equal(ctrl.stopAll(), 0);
  assert.equal(backend.log.length, 0);
});

test('停止清理：取消 timer/callback、5–20ms gain 斜坡；急停只停期待音；切背景停持續音不補播', () => {
  // stopAll
  {
    const { clock, backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    ctrl.spinStart();
    ctrl.coinArrive();
    ctrl.startAnticipation(false, 1);
    assert.ok(clock.pendingCount() > 0);
    const stopsBefore = backend.voices.map((v) => v.stops.length);
    assert.deepEqual(stopsBefore, [0, 0, 0]);
    const stopped = ctrl.stopAll();
    assert.equal(stopped, 3);
    for (const voice of backend.voices) {
      assert.equal(voice.stops.length, 1);
      assert.ok(voice.stops[0] >= STOP_FADE_MIN_MS && voice.stops[0] <= STOP_FADE_MAX_MS);
    }
    assert.equal(ctrl.activeVoiceCount(), 0);
    assert.equal(ctrl.hasAnticipation(), false);
    assert.equal(clock.pendingCount(), 0, '停止需取消所有 timer/callback');
    const logLen = backend.log.length;
    clock.advance(5000);
    assert.equal(backend.log.length, logLen, '舊 timer 不得再觸發');
    // 5–20ms clamp
    ctrl.coinArrive();
    const target = backend.voices[backend.voices.length - 1];
    ctrl.stopAll(999);
    assert.equal(target.stops[target.stops.length - 1], STOP_FADE_MAX_MS);
    clock.advance(30);
    ctrl.coinArrive();
    const target2 = backend.voices[backend.voices.length - 1];
    ctrl.stopAll(0);
    assert.equal(target2.stops[target2.stops.length - 1], STOP_FADE_MIN_MS);
  }
  // 切關立即停所有進行中／排程音不播，且不再接受新音
  {
    const { clock, backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    ctrl.spinStart();
    ctrl.coinArrive();
    ctrl.startAnticipation(false, 9);
    assert.ok(clock.pendingCount() > 0);
    assert.equal(ctrl.setEnabled(false), true);
    assert.equal(ctrl.isEnabled(), false);
    assert.equal(ctrl.activeVoiceCount(), 0);
    assert.equal(ctrl.hasAnticipation(), false);
    assert.equal(clock.pendingCount(), 0, '切關取消所有排程 timer');
    for (const voice of backend.voices) {
      assert.equal(voice.stops.length, 1, `${voice.sound} 需被停止`);
      assert.ok(voice.stops[0] >= STOP_FADE_MIN_MS && voice.stops[0] <= STOP_FADE_MAX_MS);
    }
    const logLen = backend.log.length;
    assert.equal(ctrl.spinStart(), false);
    assert.equal(ctrl.coinArrive(), false);
    assert.equal(backend.log.length, logLen, '切關後不播任何音');
    clock.advance(3000);
    assert.equal(backend.log.length, logLen);
  }
  // 急停只停期待音，其他音不動
  {
    const { clock, backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    ctrl.coinArrive();
    ctrl.startAnticipation(false, 2);
    assert.equal(clock.pendingCount(), 2);
    assert.equal(ctrl.stopAnticipation(), true);
    const coin = backend.voices.find((v) => v.sound === 'coinArrive') as FakeVoice;
    const antic = backend.voices.find((v) => v.sound === 'anticipation') as FakeVoice;
    assert.equal(antic.stops.length, 1);
    assert.ok(antic.stops[0] >= STOP_FADE_MIN_MS && antic.stops[0] <= STOP_FADE_MAX_MS);
    assert.equal(coin.stops.length, 0, '急停不應停掉非期待音');
    assert.equal(ctrl.activeVoiceCount(), 1);
    assert.equal(ctrl.hasAnticipation(), false);
    assert.equal(clock.pendingCount(), 1, '僅取消期待音 timer');
  }
  // 期待升調：同狀態不重啟、最後一欄強階再升、正常結束收尾
  {
    const { backend, ctrl } = makeController();
    ctrl.setUnlocked(true);
    assert.equal(ctrl.startAnticipation(false, 3), true);
    assert.equal(ctrl.startAnticipation(false, 3), false, '同焦點重複呼叫不重啟');
    assert.equal(ctrl.startAnticipation(true, 3), true, '最後一欄強階再升');
    const antics = backend.voices.filter((v) => v.sound === 'anticipation');
    assert.equal(antics.length, 2);
    assert.equal(antics[0].stops.length, 1, '舊升調被斜坡停止');
    assert.equal(antics[1].strong, true);
    assert.equal(ctrl.finishAnticipation(), true);
    assert.equal(backend.voices[antics.indexOf(antics[1])].stops.length >= 1, true);
    assert.equal(backend.log.some((l) => l.sound === 'anticipationFinish'), true);
  }
  // 切背景：停持續音、切回不補播
  {
    const clock = new FakeClock();
    const backend = new FakeBackend(clock);
    const ctrl = new Slot53AudioController(backend, clock, true);
    ctrl.setUnlocked(true);
    ctrl.coinArrive();
    ctrl.startAnticipation(false, 4);
    assert.equal(ctrl.hasAnticipation(), true);
    ctrl.setBackgrounded(true);
    assert.equal(ctrl.hasAnticipation(), false, '切背景停持續音');
    const coin = backend.voices.find((v) => v.sound === 'coinArrive') as FakeVoice;
    assert.equal(coin.stops.length, 0);
    const logLen = backend.log.length;
    ctrl.coinArrive();
    assert.equal(backend.log.length, logLen, '背景期間不播新音');
    ctrl.setBackgrounded(false);
    assert.equal(backend.log.length, logLen, '切回不補播');
    assert.equal(ctrl.hasAnticipation(), false);
    clock.advance(100);
    ctrl.coinArrive();
    assert.equal(backend.log.length, logLen + 1, '切回後新事件才播');
  }
});

test('防劇透時機（注入 clock）：回應到達零音效、停輪觸發與報獎卡錯開、倍率更新才播', () => {
  const { clock, backend, ctrl } = makeController();
  ctrl.setUnlocked(true);
  const logAt = (sound: string) => backend.log.filter((l) => l.sound === sound).map((l) => l.at);

  // t=0 回應到達：零結果音效、不排程
  ctrl.onSpinResponse();
  assert.equal(backend.log.length, 0, '回應到達不得播任何結果音');
  assert.equal(clock.pendingCount(), 0);

  // t=0 起轉
  assert.equal(ctrl.spinStart(), true);
  assert.deepEqual(logAt('spinStart'), [0]);

  // t=700 停輪集滿（免費觸發）才播，非回應時
  clock.advance(700);
  assert.equal(ctrl.reelStop(false), true);
  assert.equal(ctrl.reelsStopped(true), true);
  assert.deepEqual(logAt('freeGameTrigger'), [700]);
  assert.equal(ctrl.lineCountTick(0), false, '0 贏分不出聲');
  assert.equal(backend.log.some((l) => l.sound === 'lineTick'), false);
  assert.ok(logAt('reelStop').includes(700));

  // t=1100 報獎卡彈出（與停輪觸發錯開）
  clock.advance(400);
  assert.equal(ctrl.freeGameIntro(), true);
  assert.deepEqual(logAt('freeGameIntro'), [1100]);
  assert.notDeepEqual(logAt('freeGameTrigger'), logAt('freeGameIntro'));
  assert.ok((logAt('freeGameIntro')[0] ?? -1) > (logAt('freeGameTrigger')[0] ?? -1));

  // t=1200 金點抵達、t=1300 倍率實際更新才播
  clock.advance(100);
  assert.equal(ctrl.goldDotArrive(), true);
  clock.advance(100);
  assert.equal(ctrl.multiplierUpgrade(), true);
  assert.equal(backend.log.some((l) => l.sound === 'multiplierUpgrade' && l.at < 1300), false);

  // 結算 count-up 滴答節流、0 靜音
  assert.equal(ctrl.settlementCountTick(0), false);
  clock.advance(50); // 1350
  assert.equal(ctrl.settlementCountTick(500), true);
  assert.equal(ctrl.settlementCountTick(500), false);
  clock.advance(64); // 1414 < 65ms since 1350
  assert.equal(ctrl.settlementCountTick(500), false);
  clock.advance(1); // 1415
  assert.equal(ctrl.settlementCountTick(500), true);
  assert.deepEqual(logAt('settlementTick'), [1350, 1415]);
  assert.equal(backend.log.some((l) => l.sound === 'lineTick'), false);
});
