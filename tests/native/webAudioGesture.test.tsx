// tests/native/webAudioGesture.test.tsx — Chrome and Safari park an AudioContext
// built outside a user gesture in `suspended`, and Safari honours `resume()`
// only when it is called synchronously inside the gesture. So the context must
// not exist until a gesture builds it.
//
// Both halves are asserted here. A test that only proved "nothing is built on
// mount" would pass just as green on a build that never plays audio at all.
import { stubFetch } from './helpers/stubFetch';
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

type Handler = () => void;

let constructed = 0;
let resumeCalls = 0;
let decodeCalls = 0;
let ctxState: string;
let handlers: Map<string, Handler>;

const node = () => ({ gain: { value: 0, setTargetAtTime() {} }, connect() {} });

class FakeAudioContext {
  state: string;
  currentTime = 0;
  constructor() {
    constructed += 1;
    this.state = ctxState;
  }
  resume() {
    resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  decodeAudioData() {
    decodeCalls += 1;
    return Promise.resolve({ duration: 1, sampleRate: 48000, getChannelData: () => new Float32Array([1]) } as unknown as AudioBuffer);
  }
  createGain() {
    return node();
  }
  get destination() {
    return {};
  }
}

function loadEngine() {
  let mod!: typeof import('@/lib/device/audioEngine.web');
  jest.isolateModules(() => {
    mod = require('@/lib/device/audioEngine.web') as typeof import('@/lib/device/audioEngine.web');
  });
  return mod;
}

beforeEach(() => {
  constructed = 0;
  resumeCalls = 0;
  decodeCalls = 0;
  ctxState = 'suspended';
  handlers = new Map();
  (globalThis as Record<string, unknown>).window = { AudioContext: FakeAudioContext };
  (globalThis as Record<string, unknown>).navigator = {};
  (globalThis as Record<string, unknown>).document = {
    addEventListener: (event: string, fn: Handler) => handlers.set(event, fn),
  };
  stubFetch(jest.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).window;
  delete (globalThis as Record<string, unknown>).document;
  delete (globalThis as Record<string, unknown>).navigator;
});

describe('the web AudioContext waits for a gesture', () => {
  it('builds no context while preloading on start', async () => {
    const engine = loadEngine();

    await engine.startAudio();

    expect(constructed).toBe(0);
    // The floor: preloading must still have done its work, or "no context"
    // would be true of a preload that never ran.
    expect(globalThis.fetch).toHaveBeenCalled();
  });

  it('asks for one effect at a time, and for all the rest at the first gesture', async () => {
    let failFirst!: () => void;
    const first = new Promise((_, reject) => { failFirst = () => reject(new Error('offline')); });
    stubFetch(jest.fn(() => new Promise(() => {})).mockReturnValueOnce(first));
    // Jest stands every file in for one asset, and one asset is fetched once.
    jest.doMock('@/lib/device/soundAssets', () => {
      const actual = jest.requireActual<typeof import('@/lib/device/soundAssets')>('@/lib/device/soundAssets');
      return { ...actual, SOUND_FILES: Object.fromEntries(Object.keys(actual.SOUND_FILES).map((file, i) => [file, () => i + 1])) };
    });
    const engine = loadEngine();
    jest.dontMock('@/lib/device/soundAssets');
    void engine.startAudio();
    await Promise.resolve();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    failFirst();
    await new Promise((resolve) => setImmediate(resolve));
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);

    handlers.get('pointerdown')!();

    expect((globalThis.fetch as jest.Mock).mock.calls.length).toBeGreaterThan(20);
  });

  it('builds the context on the first gesture, and resumes it before any await', async () => {
    const engine = loadEngine();
    await engine.startAudio();

    const onPointerDown = handlers.get('pointerdown');
    expect(onPointerDown).toBeDefined();

    onPointerDown!();

    // Read synchronously — nothing is awaited between here and the handler, so
    // a resume() sitting behind an await would not have run yet.
    expect(constructed).toBe(1);
    expect(resumeCalls).toBe(1);
  });

  it('resumes from Safari\'s interrupted state, not just suspended', async () => {
    ctxState = 'interrupted';
    const engine = loadEngine();
    await engine.startAudio();

    handlers.get('pointerdown')!();

    expect(resumeCalls).toBe(1);
  });

  it('decodes what the preload fetched only once there is a context to decode with', async () => {
    const engine = loadEngine();
    await engine.startAudio();

    // Bytes are fetched on start, but nothing can decode them yet.
    expect(decodeCalls).toBe(0);

    handlers.get('pointerdown')!();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(decodeCalls).toBeGreaterThan(0);
  });

  it('asks for the playback session, so the ringer switch does not silence it', async () => {
    const session = { type: 'ambient' };
    (globalThis as Record<string, unknown>).navigator = { audioSession: session };
    const engine = loadEngine();
    void engine.startAudio();

    handlers.get('pointerdown')!();

    expect(session.type).toBe('playback');
  });

  it('leaves the session to the player\'s own music until a volume is above 0', async () => {
    const session = { type: 'auto' };
    (globalThis as Record<string, unknown>).navigator = { audioSession: session };
    const engine = loadEngine();
    for (const bus of ['sfx', 'sting', 'music'] as const) engine.setBusTrim(bus, 0);
    void engine.startAudio();

    handlers.get('pointerdown')!();
    expect(constructed).toBe(1);
    expect(session.type).toBe('auto');

    engine.setBusTrim('music', 0.5);
    expect(session.type).toBe('playback');
  });

  // The floor: every browser but Safari has no audioSession at all, and the
  // unlock still has to build and resume the context rather than throwing.
  it('unlocks normally in a browser with no audio session to ask about', async () => {
    (globalThis as Record<string, unknown>).navigator = {};
    const engine = loadEngine();
    void engine.startAudio();

    expect(() => handlers.get('pointerdown')!()).not.toThrow();
    expect(constructed).toBe(1);
    expect(resumeCalls).toBe(1);
  });

  // A browser with no output device rejects resume(); unhandled, it is reported as a crash.
  it('handles a resume() the browser refuses', async () => {
    const refused = Promise.reject(new Error('Failed to start the audio device'));
    refused.then(undefined, () => {});
    const handled = jest.spyOn(refused, 'catch');
    jest.spyOn(FakeAudioContext.prototype, 'resume').mockReturnValueOnce(refused);
    const engine = loadEngine();
    await engine.startAudio();

    handlers.get('pointerdown')!();

    expect(handled).toHaveBeenCalled();
  });

  it('keeps listening, so a later interruption recovers on the next tap', async () => {
    const engine = loadEngine();
    await engine.startAudio();

    const tap = handlers.get('pointerdown')!;
    tap();
    expect(resumeCalls).toBe(1);

    // A phone call, or another app taking the audio session, after the tap
    // that first unlocked it.
    tap();

    // Still the one context — the listener recovers it rather than rebuilding.
    expect(constructed).toBe(1);
    expect(resumeCalls).toBe(1);
  });
});
