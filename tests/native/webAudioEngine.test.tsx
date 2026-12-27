import { stubFetch } from './helpers/stubFetch';
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { MockContext, audioApiState, buffer, type MockNode } from './mocks/audioApi';
import { gainAt, hitAt, settle, slideThenHit } from './helpers/feedback';

// Jest gives every asset the same id, and the engine keys what it has decoded by id.
jest.mock('@/lib/device/musicTracks', () => ({ TRACKS: { menu: () => 101, hand: () => 102 } }));

const OUTPUT_LATENCY_S = 0.04;
const DECODED = 'decoded';

let ctx: WebContext | null;
let handlers: Map<string, () => void>;
let failing: number;
let requests: number;

class WebContext extends MockContext {
  constructor() {
    super({ sampleRate: 48000 });
    ctx = this;
  }
  /** As a browser reports it: the sample leaving the speaker now was rendered one output latency ago. */
  getOutputTimestamp() {
    return { contextTime: this.currentTime - OUTPUT_LATENCY_S, performanceTime: performance.now() };
  }
  async decodeAudioData() {
    return buffer(DECODED, 48000);
  }
}

type Engine = typeof import('@/lib/device/audioEngine.web');

async function engineAfterTap(): Promise<Engine> {
  let engine!: Engine;
  jest.isolateModules(() => {
    engine = require('@/lib/device/audioEngine.web') as Engine;
  });
  await engine.startAudio();
  handlers.get('pointerdown')!();
  await settle(100);
  return engine;
}

const started = (loop = false) => (ctx?.nodes ?? []).filter((n: MockNode) => n.kind === 'source' && n.startedAt !== undefined && n.loop === loop);

beforeEach(() => {
  jest.useFakeTimers();
  ctx = null;
  handlers = new Map();
  failing = 0;
  requests = 0;
  Object.assign(globalThis, {
    window: { AudioContext: WebContext },
    document: { hidden: false, addEventListener: (event: string, fn: () => void) => handlers.set(event, fn) },
  });
  stubFetch(
    jest.fn(async () => {
      requests++;
      if (failing > 0) {
        failing--;
        return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(8) };
      }
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    })
  );
});

afterEach(() => {
  jest.useRealTimers();
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).document;
});

describe('the web audio engine', () => {
  it('plays a cue timed for now on a device whose output lags, and drops one 100 ms late', async () => {
    const engine = await engineAfterTap();
    const now = performance.now();
    engine.play('pass', { at: now });
    expect(started()).toHaveLength(1);
    expect(started()[0].startedAt).toBeCloseTo(ctx!.currentTime, 3);
    engine.play('pass', { at: now - 100 });
    expect(started()).toHaveLength(1);
    expect(engine.engineStats()).toMatchObject({ plays: 1, dropped: 1 });
  });

  it('lands the hit of a file that opens on silence and a slide on the time given, one output latency early', async () => {
    audioApiState().pcm = () => slideThenHit(0.003, 0.062);
    const engine = await engineAfterTap();
    const at = performance.now() + 250;
    engine.play('play', { at });
    const [s] = started();
    expect(s.offset).toBeCloseTo(0.003, 3);
    expect(hitAt(s, 0.062)).toBeCloseTo(ctx!.currentTime + 0.25 - OUTPUT_LATENCY_S, 3);
  });

  it('a duck asked for ahead of time leaves the music alone until it is due, then holds it', async () => {
    const engine = await engineAfterTap();
    engine.music('menu');
    await settle(1000);
    const bus = started()[0].outputs[0].outputs[0];
    const at = performance.now() + 500;
    engine.ramp('music', 0.355, { at, ms: 60 });
    engine.ramp('music', 1, { at: at + 2500, ms: 400 });
    const due = ctx!.currentTime + 0.5 - OUTPUT_LATENCY_S;
    expect(gainAt(bus, due - 0.01)).toBe(1);
    for (const s of [0.1, 1.2, 2.49]) expect(gainAt(bus, due + s)).toBeCloseTo(0.355, 2);
    expect(gainAt(bus, due + 2.9)).toBeCloseTo(1, 1);
  });

  it('a track change crossfades', async () => {
    const engine = await engineAfterTap();
    engine.music('menu');
    await settle(2000);
    const [menu] = started();
    engine.music('hand');
    const t = ctx!.currentTime;
    await settle(100);
    const hand = started().find((n) => n.outputs[0] !== menu.outputs[0])!;
    for (const g of [gainAt(menu.outputs[0], t + 0.15), gainAt(hand.outputs[0], hand.startedAt! + 0.1)]) {
      expect(g).toBeGreaterThan(0.05);
      expect(g).toBeLessThan(0.95);
    }
    expect(gainAt(menu.outputs[0], t + 0.59)).toBeLessThan(0.05);
  });

  it('plays the old loop until the new one is decoded, and holds the two only while they cross', async () => {
    const engine = await engineAfterTap();
    engine.music('menu');
    await settle(2000);
    const [menu] = started();
    const playing = menu.outputs[0];
    let arrive!: () => void;
    ctx!.decodeAudioData = () => new Promise((done) => (arrive = () => done(buffer(DECODED, 48000))));
    engine.music('hand');
    await settle(3000);
    expect(started().every((n) => n.outputs[0] === playing)).toBe(true);
    // The menu deck's own trim, then the bus trim, then the -3 dB master.
    expect(gainAt(playing, ctx!.currentTime)).toBeCloseTo(0.7, 2);
    const master = playing.outputs[0].outputs[0].outputs[0];
    expect(master.gain.value).toBeCloseTo(0.708, 3);
    expect(master.outputs[0].kind).toBe('destination');
    arrive();
    await settle(100);
    expect(started().some((n) => n.outputs[0] !== playing)).toBe(true);
    expect(engine.engineStats().resident).toBe(2);
    await settle(1000);
    expect(engine.engineStats().resident).toBe(1);
  });

  it('what failed to load is asked for again at the next gesture, effects and music both', async () => {
    failing = 1000;
    const engine = await engineAfterTap();
    engine.music('menu');
    engine.play('pass');
    await settle(100);
    expect(started()).toEqual([]);
    failing = 0;
    const before = requests;
    handlers.get('pointerdown')!();
    await settle(100);
    expect(requests).toBeGreaterThan(before);
    expect(started()).not.toEqual([]);
    const music = started().length;
    engine.play('pass');
    expect(started()).toHaveLength(music + 1);
    const loaded = requests;
    handlers.get('pointerdown')!();
    await settle(100);
    expect(requests).toBe(loaded);
  });
});
