import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { AppState } from 'react-native';
import type * as assetFiles from '@/lib/device/assetFiles';
import * as nativeEngine from '@/lib/device/audioEngine';
import * as webEngine from '@/lib/device/audioEngine.web';
import { SOUNDS, SOUND_FILES } from '@/lib/device/soundAssets';
import { api, appStateHandler, ctxTime, effects, fileOf, gainAt, hitAt, hostMusic, loops, settle, slideThenHit, soundOf, startsOf, voiceGain } from './helpers/feedback';

const sameSurface: typeof nativeEngine = webEngine;
const lastContext = () => api().contexts.at(-1)!;

function isolated(run: (engine: typeof nativeEngine, files: typeof assetFiles) => Promise<void>): () => Promise<void> {
  return async () => {
    let engine!: typeof nativeEngine;
    let files!: typeof assetFiles;
    jest.isolateModules(() => {
      files = require('@/lib/device/assetFiles');
      engine = require('@/lib/device/audioEngine');
      hostMusic(require('@/lib/device/deckStore'));
    });
    await run(engine, files);
  };
}

describe('the audio engine', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('has the same surface on web and native', () => {
    expect(Object.keys(sameSurface).sort()).toEqual(Object.keys(nativeEngine).sort());
  });

  it('configures the session once, to obey the ring switch and mix with other apps, before building its one context', isolated(async (engine) => {
    await engine.startAudio();
    for (let i = 0; i < 20; i++) engine.play('select');
    expect(api().log).toEqual(['session', 'context', 'preferLowLatency']);
    expect(api().session).toEqual([{ iosCategory: 'ambient', iosMode: 'default', iosOptions: [] }]);
  }));

  it('builds its context at 48 kHz and decodes every effect and no loop from the files expo-asset wrote', isolated(async (engine) => {
    await engine.startAudio();
    const effectCount = Object.keys(SOUND_FILES).length;
    const mine = api().decoded.slice(-effectCount);
    expect(mine.map((b) => b.path)).toEqual(Array.from({ length: effectCount }, (_, i) => `file:///asset-${i}`));
    expect(lastContext().sampleRate).toBe(48000);
    expect(new Set(mine.map((b) => b.sampleRate))).toEqual(new Set([48000]));
    expect(engine.engineStats().resident).toBe(0);
    // Every effect decoded and held under the cache cap: the mock's buffers are
    // one mono second each, so the held bytes are the count of them in float32.
    expect(engine.engineStats().effectBytes).toBe(effectCount * 48000 * 4);
  }));

  it.each([
    ['an update\'s escaped folder', 'file:///Library/Application%20Support/menu.flac', 'file:///Library/Application Support/menu.flac'],
    ['an escaped percent sign', 'file:///a%2520b/menu.flac', 'file:///a%20b/menu.flac'],
    ['a bare percent sign', 'file:///100% b/menu.flac', 'file:///100% b/menu.flac'],
    ['a development server', 'http://host/a%20b/menu.flac', 'http://host/a%20b/menu.flac'],
  ])('opens a loop by the path the tag can read, given %s', (_, given, opened) =>
    isolated(async (engine, files) => {
      jest.spyOn(files, 'localFiles').mockImplementation(async (modules) => modules.map(() => given));
      await engine.startAudio();
      engine.music('menu');
      await settle(0);
      expect(loops().map((n) => n.buffer?.path)).toEqual([opened]);
      // decodeAudioData undoes the escapes itself, and twice would be once too many.
      expect(api().decoded.at(-1)!.path).toBe(given);
    })());

  it('drops a play before start; after it, one source starts now, through its own gain, with no onEnded', isolated(async (engine) => {
    engine.play('turn');
    expect(effects()).toEqual([]);
    await engine.startAudio();
    engine.play('turn');
    const [s] = effects();
    expect(soundOf(s)).toBe('turn');
    expect(s.startedAt).toBeCloseTo(ctxTime(performance.now()), 3);
    expect(s.onEnded).toBeUndefined();
    expect(s.outputs[0].kind).toBe('gain');
  }));

  it('starts a play given a time one output latency and half an IO buffer early, and drops one more than an IO buffer late', isolated(async (engine) => {
    await engine.startAudio();
    const now = performance.now();
    engine.play('bomb', { at: now + 300, bus: 'sting' });
    engine.play('select', { at: now - 6 });
    engine.play('select', { at: now - 4 });
    engine.play('select', { at: now - 100 });
    expect(startsOf('bomb')).toEqual([expect.closeTo(ctxTime(now + 300 - 8 - 2.5), 3)]);
    expect(startsOf('select')).toEqual([expect.closeTo(ctxTime(now), 3)]);
  }));

  describe('given a file whose hit is behind silence and a slide', () => {
    const ONSET = 0.051;
    const HIT = 0.112;
    const play = (run: (engine: typeof nativeEngine) => Promise<void>) =>
      isolated(async (engine) => {
        api().pcm = () => slideThenHit(ONSET, HIT);
        await engine.startAudio();
        await run(engine);
      });

    it('a scheduled play lands its hit on the time given, from the start of its sound', play(async (engine) => {
      const at = performance.now() + 300;
      engine.play('bomb', { at, bus: 'sting' });
      const [s] = effects();
      expect(s.offset).toBeCloseTo(ONSET, 3);
      expect(hitAt(s, HIT)).toBeCloseTo(ctxTime(at - 8 - 2.5), 3);
    }));

    it('one with less time than its slide starts at once, part-way in, and still lands on time', play(async (engine) => {
      const at = performance.now() + 40;
      engine.play('bomb', { at, bus: 'sting' });
      const [s] = effects();
      expect(s.startedAt).toBeCloseTo(ctxTime(performance.now()), 3);
      expect(s.offset!).toBeGreaterThan(ONSET);
      expect(hitAt(s, HIT)).toBeCloseTo(ctxTime(at - 8 - 2.5), 3);
    }));

    it('one timed for now starts on its hit, and one with no time plays whole from its onset', play(async (engine) => {
      engine.play('bomb', { at: performance.now() });
      engine.play('bomb');
      expect(effects().map((s) => s.offset)).toEqual([expect.closeTo(HIT, 3), expect.closeTo(ONSET, 3)]);
      expect(effects().map((s) => s.startedAt)).toEqual([0, 0].map(() => expect.closeTo(ctxTime(performance.now()), 3)));
    }));

    it("measures a sound's length from its hit", play(async (engine) => {
      expect(engine.durationMs('bomb')).toBeCloseTo(1000 - HIT * 1000, 0);
    }));
  });

  it('a sound that swells rather than hits is timed by its onset', isolated(async (engine) => {
    api().pcm = () => slideThenHit(0.02, 0.4);
    await engine.startAudio();
    const at = performance.now() + 300;
    engine.play('exchange', { at });
    const [s] = effects();
    expect(hitAt(s, 0.02)).toBeCloseTo(ctxTime(at - 8 - 2.5), 3);
  }));

  it('a play given an end fades there and stops within 300 ms of it; one that ends sooner is left alone', isolated(async (engine) => {
    await engine.startAudio();
    const now = performance.now();
    engine.play('bomb', { at: now + 100, until: now + 500 });
    engine.play('turn', { at: now + 100, until: now + 5000 });
    const [cut, whole] = effects();
    const end = ctxTime(now + 500 - 8 - 2.5);
    expect(gainAt(cut.outputs[0], end - 0.01)).toBe(1);
    expect(gainAt(cut.outputs[0], end + 0.2)).toBeLessThan(0.05);
    expect(cut.stoppedAt! - end).toBeGreaterThan(0.2);
    expect(cut.stoppedAt! - end).toBeLessThanOrEqual(0.3);
    expect([whole.stoppedAt, gainAt(whole.outputs[0], end + 1)]).toEqual([undefined, 1]);
  }));

  it("frees a played effect's buffer and gain at the next play", isolated(async (engine) => {
    await engine.startAudio();
    engine.play('turn');
    const [first] = effects();
    const voice = first.outputs[0];
    await settle(1100);
    engine.play('turn');
    expect(first.buffer).toBeNull();
    expect(voice.disconnected).toBe(true);
  }));

  it('backgrounding stops what has not started and holds the buses, so nothing bursts out at resume', isolated(async (engine) => {
    await engine.startAudio();
    const now = performance.now();
    engine.play('bomb', { at: now + 500, bus: 'sting' });
    engine.ramp('music', 0.3, { at: now + 500, ms: 60 });
    const [bomb] = effects();
    appStateHandler()('background');
    expect(bomb.stoppedAt).toBeCloseTo(ctxTime(now), 3);
    expect(bomb.buffer).toBeNull();
    const busGains = lastContext().nodes.filter((n) => n.kind === 'gain').filter((_, i) => i % 2 === 1);
    expect(busGains[2].gain.events.slice(-2)).toEqual([
      { kind: 'cancel', value: NaN, time: expect.closeTo(ctxTime(now), 3) },
      { kind: 'set', value: 1, time: expect.closeTo(ctxTime(now), 3) },
    ]);
    await settle();
    expect(lastContext().state).toBe('suspended');
  }));

  it('a play dropped in the foreground because the context stopped wakes the watchdog, at most once per 2 s', isolated(async (engine) => {
    await engine.startAudio();
    const was = AppState.currentState;
    AppState.currentState = 'active';
    const first = lastContext();
    first.state = 'suspended';
    api().failResumes = 1;
    engine.play('turn');
    engine.play('turn');
    await settle(0);
    await settle(500);
    AppState.currentState = was;
    expect(first.state).toBe('closed');
    expect(engine.engineStats().rebuilds).toBe(1);
  }));

  it('a start that failed is retried when the app next becomes active', isolated(async (engine) => {
    api().failDecode = true;
    await engine.startAudio();
    expect(engine.audioState()).toBe('failed');
    api().failDecode = false;
    appStateHandler()('active');
    await engine.startAudio();
    expect(engine.audioState()).toBe('running');
  }));

  it('a session that refuses its options is a failed start, retried when the app next becomes active', isolated(async (engine) => {
    api().failSession = true;
    await expect(engine.startAudio()).resolves.toBeUndefined();
    expect(engine.audioState()).toBe('failed');
    api().failSession = false;
    appStateHandler()('active');
    await engine.startAudio();
    expect(engine.audioState()).toBe('running');
  }));

  it('plays the old loop until the new one is open, and holds the two only while they cross', isolated(async (engine) => {
    engine.music('menu');
    await engine.startAudio();
    await settle(1000);
    expect(engine.engineStats().resident).toBe(1);
    engine.music('hand');
    expect(loops().map((n) => [fileOf(n), n.outputs[0].disconnected])).toEqual([['menu', false]]);
    await settle(0);
    const [menu, hand] = loops();
    expect(gainAt(menu.outputs[0], hand.startedAt! + 0.59)).toBeLessThan(0.05);
    expect(engine.engineStats().resident).toBe(2);
    await settle(500);
    expect(menu.outputs[0].disconnected).toBe(false);
    await settle(200);
    expect(menu.outputs[0].disconnected).toBe(true);
    expect(engine.engineStats().resident).toBe(1);
  }));

  it('streams a loop, never decoding it, and opens it afresh each time it is asked back', isolated(async (engine) => {
    await engine.startAudio();
    const before = api().decoded.length;
    for (const track of ['menu', 'hand', 'menu'] as const) {
      engine.music(track);
      await settle(1000);
    }
    expect(api().decoded.length).toBe(before);
    expect(loops().map(fileOf)).toEqual(['menu', 'hand', 'menu']);
    expect(engine.engineStats().resident).toBe(1);
  }));

  it('lets go of a loop no longer wanted before it opened, and of the last one when the music is turned off', isolated(async (engine) => {
    engine.music('menu');
    await engine.startAudio();
    await settle(1000);
    engine.music('hand');
    engine.music('menu');
    await settle(0);
    expect(loops().map(fileOf)).toEqual(['menu']);
    expect(engine.engineStats().resident).toBe(1);
    engine.music(null);
    await settle(1000);
    expect(engine.engineStats().resident).toBe(0);
  }));

  it('varies a repeated effect within ±4 % pitch and ±8 % gain, never past 1; a sting and a deselect stay fixed', isolated(async (engine) => {
    await engine.startAudio();
    for (let i = 0; i < 200; i++) engine.play('reject');
    for (let i = 0; i < 20; i++) engine.play('bomb');
    engine.play('deselect');
    const rejects = effects().filter((n) => soundOf(n) === 'reject');
    const rates = rejects.map((n) => n.playbackRate.value);
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(0.96 - 1e-9);
    expect(Math.max(...rates)).toBeLessThanOrEqual(1.04 + 1e-9);
    expect(new Set(rates).size).toBeGreaterThan(1);
    for (const n of rejects) {
      expect(voiceGain(n)).toBeGreaterThanOrEqual(SOUNDS.reject.gain * 0.92 - 1e-9);
      expect(voiceGain(n)).toBeLessThanOrEqual(SOUNDS.reject.gain * 1.08 + 1e-9);
    }
    expect(new Set(effects().filter((n) => soundOf(n) === 'bomb').map((n) => n.playbackRate.value))).toEqual(new Set([1]));
    const [deselect] = effects().filter((n) => soundOf(n) === 'deselect');
    expect([deselect.playbackRate.value, voiceGain(deselect)]).toEqual([0.9, 0.75]);
  }));

  it('drops a play while the context is not running, and does not queue it', isolated(async (engine) => {
    await engine.startAudio();
    lastContext().state = 'suspended';
    engine.play('turn');
    lastContext().state = 'running';
    await settle(1000);
    expect(effects()).toEqual([]);
  }));

  it('music asked for before start begins once started, looped, from its track', isolated(async (engine) => {
    engine.music('menu');
    await engine.startAudio();
    await settle(0);
    expect(loops().map(fileOf)).toEqual(['menu']);
  }));

  it('a switch crossfades over 600 ms at one time, and lets the old deck go at the fade end', isolated(async (engine) => {
    await engine.startAudio();
    engine.music('menu');
    await settle(1000);
    const t = ctxTime(performance.now());
    engine.music('hand');
    await settle(0);
    const [menu, hand] = loops();
    const gains = [menu.outputs[0], hand.outputs[0]];
    const heard = (ms: number) => gains.map((g) => gainAt(g, t + ms / 1000));
    // Each deck fades to its own trim: the loops are mastered 4.5 LU apart.
    expect(heard(0)).toEqual([expect.closeTo(0.7, 2), 0]);
    const [falling, rising] = heard(100);
    for (const g of [falling, rising]) {
      expect(g).toBeGreaterThan(0.05);
      expect(g).toBeLessThan(0.95);
    }
    expect(heard(599)).toEqual([expect.closeTo(0, 1), expect.closeTo(1.175, 1)]);
    await settle(590);
    expect(menu.outputs[0].disconnected).toBe(false);
    await settle(40);
    expect(menu.outputs[0].disconnected).toBe(true);
  }));

  it('a second switch mid-fade fades on from where the first had got to, and retired decks are freed once faded', isolated(async (engine) => {
    await engine.startAudio();
    engine.music('menu');
    await settle(1000);
    engine.music('hand');
    await settle(200);
    const t2 = ctxTime(performance.now());
    engine.music('menu');
    await settle(0);
    const [menu, hand] = loops();
    const [menuGain, handGain] = [menu.outputs[0], hand.outputs[0]];
    const reached = gainAt(handGain, t2);
    expect(reached).toBeGreaterThan(0.5);
    expect(reached).toBeLessThan(1.175);
    expect(gainAt(handGain, t2 + 0.01)).toBeLessThan(reached);
    expect(gainAt(handGain, t2 + 0.01)).toBeGreaterThan(reached * 0.8);
    expect(gainAt(handGain, t2 + 0.59)).toBeLessThan(0.05);
    await settle(1000);
    expect([menuGain.disconnected, handGain.disconnected]).toEqual([true, true]);
    expect(api().speaker).toEqual([]);
  }));

  it('a track replaced before it was open is never heard', isolated(async (engine) => {
    await engine.startAudio();
    engine.music('menu');
    engine.music('hand');
    await settle(0);
    expect(loops().map(fileOf)).toEqual(['hand']);
  }));

  it('a context that does not run after the app returns is rebuilt, and the wanted track restarts in it', isolated(async (engine) => {
    await engine.startAudio();
    engine.music('menu');
    const first = lastContext();
    first.state = 'suspended';
    api().failResumes = 1;
    appStateHandler()('active');
    await settle(0);
    await settle(500);
    expect(first.state).toBe('closed');
    expect(lastContext()).not.toBe(first);
    expect(lastContext().state).toBe('running');
    expect(loops().filter((n) => api().contexts.at(-1)!.nodes.includes(n)).map(fileOf)).toEqual(['menu']);
    expect(engine.audioState()).toBe('running');
  }));

  it('a context that reports running with a clock that stands still is rebuilt too', isolated(async (engine) => {
    await engine.startAudio();
    const first = lastContext();
    first.freeze();
    appStateHandler()('active');
    await settle(0);
    await settle(500);
    expect(first.state).toBe('closed');
    expect(lastContext()).not.toBe(first);
  }));

  it('a watchdog that fires after the app went back to the background rebuilds nothing', isolated(async (engine) => {
    await engine.startAudio();
    const first = lastContext();
    first.state = 'suspended';
    api().failResumes = 1;
    appStateHandler()('active');
    await settle(0);
    const was = AppState.currentState;
    AppState.currentState = 'background';
    appStateHandler()('background');
    await settle(500);
    AppState.currentState = was;
    expect(lastContext()).toBe(first);
    expect(engine.engineStats().rebuilds).toBe(0);
  }));

  it('a rebuild the app backgrounds under leaves its new context suspended, with no music', isolated(async (engine) => {
    await engine.startAudio();
    engine.music('menu');
    const first = lastContext();
    first.state = 'suspended';
    api().failResumes = 1;
    appStateHandler()('active');
    await settle(0);
    jest.advanceTimersByTime(500);
    const was = AppState.currentState;
    AppState.currentState = 'background';
    appStateHandler()('background');
    await settle(0);
    AppState.currentState = was;
    const rebuilt = lastContext();
    expect(rebuilt).not.toBe(first);
    expect(rebuilt.state).toBe('suspended');
    expect(loops().filter((n) => rebuilt.nodes.includes(n))).toEqual([]);
  }));

  it('a failed start leaves play harmless', isolated(async (engine) => {
    api().failDecode = true;
    await expect(engine.startAudio()).resolves.toBeUndefined();
    expect(() => engine.play('bomb')).not.toThrow();
    expect(effects()).toEqual([]);
    expect(engine.audioState()).toBe('failed');
  }));

  it('a trim set before start is the bus level once the context runs, summed through the -3 dB master', isolated(async (engine) => {
    engine.setBusTrim('music', 0.5);
    await engine.startAudio();
    engine.music('menu');
    await settle(0);
    const bus = loops()[0].outputs[0].outputs[0];
    expect(bus.outputs[0].gain.value).toBe(0.5);
    const master = bus.outputs[0].outputs[0];
    expect(master.gain.value).toBeCloseTo(0.708, 3);
    expect(master.outputs[0].kind).toBe('destination');
  }));
});
