interface ParamEvent {
  kind: "set" | "ramp" | "target" | "cancel" | "hold";
  value: number;
  time: number;
  tau?: number;
}

export interface MockParam {
  value: number;
  /** Where an automation with nothing before it starts, as in the native library, whatever `value` was. */
  readonly defaultValue: number;
  events: ParamEvent[];
  setValueAtTime(v: number, t: number): MockParam;
  linearRampToValueAtTime(v: number, t: number): MockParam;
  setTargetAtTime(v: number, t: number, tau: number): MockParam;
  cancelScheduledValues(t: number): MockParam;
  cancelAndHoldAtTime(t: number): MockParam;
}

interface MockBuffer {
  path: string;
  duration: number;
  sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

export interface MockNode {
  id: number;
  kind: "gain" | "source" | "destination";
  outputs: MockNode[];
  disconnected: boolean;
  gain: MockParam;
  playbackRate: MockParam;
  buffer: MockBuffer | null;
  loop: boolean;
  startedAt?: number;
  offset?: number;
  startedWith?: MockBuffer | null;
  stoppedAt?: number;
  /** A streamed loop whose `<Audio>` has gone: it is silent. */
  unmounted?: boolean;
  onEnded?: unknown;
  connect(to: MockNode): MockNode;
  disconnect(): void;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

interface AudioApiState {
  log: string[];
  session: unknown[];
  contexts: MockContext[];
  decoded: MockBuffer[];
  nextId: number;
  epoch: number;
  failResumes: number;
  failDecode: boolean;
  failSession: boolean;
  /** A streamed file that cannot be opened: natively its `<Audio>` still loads, with no length. */
  failOpen: boolean;
  /** Files of streamed loops that connected themselves to the speaker, past every gain. */
  speaker: string[];
  /** Holds every decode back until it settles. */
  holdDecode: Promise<void> | null;
  durationS: number;
  /** The decoded samples of the effect at `path`; by default sound from the first sample. */
  pcm: ((path: string) => Float32Array) | null;
}

export function audioApiState(): AudioApiState {
  const g = globalThis as { __audioApi?: AudioApiState };
  g.__audioApi ??= { log: [], session: [], contexts: [], decoded: [], nextId: 0, epoch: 0, failResumes: 0, failDecode: false, failSession: false, failOpen: false, speaker: [], holdDecode: null, durationS: 1, pcm: null };
  return g.__audioApi;
}

type Line = ParamEvent[];

function walk(initial: number, line: Line, t: number): number {
  let v = initial;
  let from = 0;
  for (const [i, e] of line.entries()) {
    if (e.kind === "ramp") {
      if (t < e.time) return v + ((e.value - v) * (t - from)) / (e.time - from);
      v = e.value;
    } else {
      if (t < e.time) return v;
      if (e.kind === "set") v = e.value;
      else v = e.value + (v - e.value) * Math.exp(-(Math.min(t, line[i + 1]?.time ?? t) - e.time) / e.tau!);
    }
    from = e.time;
  }
  return v;
}

/** What a param reads at `t` once every call made on it has been honoured, as the Web Audio spec orders them. */
export function valueAt(p: MockParam, t: number): number {
  let line: Line = [];
  for (const e of p.events) {
    const next = line.findIndex((x) => x.time > e.time);
    const at = next === -1 ? line.length : next;
    if (e.kind === "cancel") line = line.filter((x) => x.time < e.time);
    else if (e.kind === "hold") {
      const held = walk(p.defaultValue, line, e.time);
      const kind = line[at]?.kind === "ramp" ? "ramp" : line[at - 1]?.kind === "target" ? "set" : null;
      line = [...line.slice(0, at), ...(kind ? [{ kind, value: held, time: e.time } as ParamEvent] : [])];
    } else line.splice(at, 0, e);
  }
  return walk(p.defaultValue, line, t);
}

/** Assigning `value` also schedules it, as in the library: a cancel at that same time takes it back. */
function param(value: number, time: () => number): MockParam {
  let now = value;
  const p: MockParam = {
    get value() { return now; },
    set value(v: number) { p.setValueAtTime(v, time()); },
    defaultValue: value,
    events: [],
    setValueAtTime(v, t) { p.events.push({ kind: "set", value: v, time: t }); now = v; return p; },
    linearRampToValueAtTime(v, t) { p.events.push({ kind: "ramp", value: v, time: t }); return p; },
    setTargetAtTime(v, t, tau) { p.events.push({ kind: "target", value: v, time: t, tau }); return p; },
    cancelScheduledValues(t) { p.events.push({ kind: "cancel", value: NaN, time: t }); return p; },
    cancelAndHoldAtTime(t) { p.events.push({ kind: "hold", value: NaN, time: t }); return p; },
  };
  return p;
}

function node(kind: MockNode["kind"], ctx: MockContext | null): MockNode {
  const time = () => ctx?.currentTime ?? 0;
  const n: MockNode = {
    id: audioApiState().nextId++,
    kind,
    outputs: [],
    disconnected: false,
    gain: param(1, time),
    playbackRate: param(1, time),
    buffer: null,
    loop: false,
    connect(to) { n.outputs.push(to); return to; },
    disconnect() { n.disconnected = true; n.outputs = []; },
    start(when = 0, offset = 0) { n.startedAt = when; n.offset = offset; n.startedWith = n.buffer; },
    stop(when = 0) { n.stoppedAt = when; },
  };
  ctx?.nodes.push(n);
  return n;
}

export class MockContext {
  state: "running" | "suspended" | "closed" = "suspended";
  readonly sampleRate: number;
  readonly destination = node("destination", null);
  readonly nodes: MockNode[] = [];
  private frozenAt: number | null = null;

  constructor(options?: { sampleRate?: number }) {
    const s = audioApiState();
    s.log.push("context");
    this.sampleRate = options?.sampleRate ?? 44100;
    s.contexts.push(this);
  }
  get currentTime(): number {
    return this.frozenAt ?? performance.now() / 1000 + 10;
  }
  freeze(): void {
    this.frozenAt = this.currentTime;
  }
  async resume(): Promise<void> {
    const s = audioApiState();
    if (s.failResumes > 0) {
      s.failResumes--;
      throw new Error("resume refused");
    }
    this.state = "running";
  }
  async suspend(): Promise<void> {
    this.state = "suspended";
  }
  async close(): Promise<void> {
    this.state = "closed";
  }
  createGain(): MockNode {
    return node("gain", this);
  }
  createBufferSource(): MockNode {
    return node("source", this);
  }
  createMediaElementSource(element: MockElement): MockNode {
    const n = node("source", this);
    n.loop = true;
    n.buffer = buffer(element.uri, this.sampleRate);
    element.routed = { node: n, context: this };
    // As the library: a media source left with no output hands a file still playing to the speaker.
    n.disconnect = () => {
      n.disconnected = true;
      if (element.paused) n.outputs = [];
      else {
        audioApiState().speaker.push(element.uri);
        n.outputs = [this.destination];
      }
    };
    return n;
  }
}

/** What `<Audio>` hands out: a looping file that sounds once routed and played. */
export interface MockElement {
  uri: string;
  paused: boolean;
  routed?: { node: MockNode; context: MockContext };
  play(): void;
}

export function mediaElement(uri: string): MockElement {
  const element: MockElement = {
    uri,
    paused: true,
    play: () => {
      element.paused = false;
      element.routed!.node.start(element.routed!.context.currentTime);
    },
  };
  return element;
}

function mockAudio() {
  const React = require("react") as typeof import("react");
  const Tag = React.createContext({ duration: 0 });
  const Audio = React.forwardRef<MockElement, { source?: string; onLoad(): void; children?: React.ReactNode }>(function Audio({ source, onLoad, children }, ref) {
    const element = React.useRef(mediaElement(source!));
    const [duration, setDuration] = React.useState(0);
    React.useImperativeHandle(ref, () => element.current, []);
    React.useEffect(() => {
      const mine = element.current;
      // With no source the library neither loads nor errs. Once per mount otherwise.
      if (source) {
        setDuration(audioApiState().failOpen ? 0 : 60);
        onLoad();
      }
      return () => {
        mine.paused = true;
        if (mine.routed) mine.routed.node.unmounted = true;
      };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return React.createElement(Tag.Provider, { value: { duration } }, children);
  });
  return { Audio, useAudioTagContext: () => React.useContext(Tag) };
}

export function newEpoch(): void {
  const s = audioApiState();
  s.epoch = s.nextId;
  s.failResumes = 0;
  s.failDecode = false;
  s.failSession = false;
  s.failOpen = false;
  s.speaker.length = 0;
  s.holdDecode = null;
  s.durationS = 1;
  s.pcm = null;
  s.log.length = 0;
  s.session.length = 0;
  for (const c of s.contexts) for (const n of c.nodes) { n.gain.events.length = 0; n.playbackRate.events.length = 0; }
}

const LOUD = new Float32Array([1]);

export function buffer(path: string, sampleRate: number): MockBuffer {
  const s = audioApiState();
  return { path, duration: s.durationS, sampleRate, getChannelData: () => s.pcm?.(path) ?? LOUD };
}

export function audioApiModule() {
  const s = audioApiState();
  return {
    __esModule: true,
    AudioContext: MockContext,
    ...mockAudio(),
    AudioManager: {
      setAudioSessionOptions: (o: unknown) => {
        if (s.failSession) throw new Error("session busy");
        s.log.push("session");
        s.session.push(o);
      },
      disableSessionManagement: () => s.log.push("disableSessionManagement"),
      observeAudioInterruptions: () => s.log.push("observeAudioInterruptions"),
    },
    decodeAudioData: async (input: string, sampleRate?: number): Promise<MockBuffer> => {
      await s.holdDecode;
      if (s.failDecode) throw new Error("decode failed");
      const b = buffer(input, sampleRate ?? 48000);
      s.decoded.push(b);
      return b;
    },
    __mock: s,
  };
}

export function audioSessionModule() {
  const s = audioApiState();
  return {
    __esModule: true,
    default: {
      outputLatencyMs: () => 8,
      ioBufferMs: () => 5,
      preferLowLatency: () => void s.log.push("preferLowLatency"),
    },
  };
}
