import { jest } from '@jest/globals';
import { act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SOUNDS, SOUND_FILES, TAKES, type SoundFile, type SoundId } from '@/lib/device/soundAssets';
import { TRACKS } from '@/lib/device/musicTracks';
import { turboHapticsState } from '../mocks/turboHaptics';
import { audioApiState, mediaElement, valueAt, type MockNode } from '../mocks/audioApi';

const KEYS = [...Object.keys(SOUND_FILES), ...Object.keys(TRACKS)];

export const api = audioApiState;
export const ctxTime = (jsMs: number) => jsMs / 1000 + 10;
export const ctxAt = (jsMs: number) => ctxTime(jsMs - 8 - 5 / 2);

const sources = () =>
  api()
    .contexts.flatMap((c) => c.nodes)
    .filter((n) => n.kind === 'source' && n.id >= api().epoch && n.startedAt !== undefined && !(n.stoppedAt !== undefined && n.stoppedAt < n.startedAt));

export const effects = () => sources().filter((n) => !n.loop);
export const loops = () => sources().filter((n) => n.loop);
/** Loops still on their way to the speaker: neither let go by the engine nor unmounted. */
export const sounding = () => loops().filter((n) => !n.unmounted && !n.outputs[0]?.disconnected);
export const fileOf = (n: MockNode) => {
  const buffer = n.startedWith ?? n.buffer;
  return buffer ? KEYS[Number(buffer.path.slice('file:///asset-'.length))] : undefined;
};

export function soundOf(n: MockNode): SoundId | undefined {
  const heard = fileOf(n);
  const file = Object.keys(TAKES).find((f) => TAKES[f as SoundFile]!.includes(heard as SoundFile)) ?? heard;
  const oneTake = (Object.keys(SOUNDS) as SoundId[]).find((id) => heard !== file && SOUNDS[id].file === heard && SOUNDS[id].gain === voiceGain(n));
  if (oneTake) return oneTake;
  const ids = (Object.keys(SOUNDS) as SoundId[]).filter((id) => SOUNDS[id].file === file);
  const unpitched = ids.filter((id) => SOUNDS[id].rate === undefined);
  return (
    ids.find((id) => SOUNDS[id].rate === n.playbackRate.value) ??
    unpitched.find((id) => !SOUNDS[id].vary && SOUNDS[id].gain === voiceGain(n)) ??
    unpitched[0]
  );
}

export const sounds = () => effects().map(soundOf);
export const startsOf = (id: SoundId) => effects().filter((n) => soundOf(n) === id).map((n) => n.startedAt!);
/** The context time a voice's hit, its samples' first loud one, is played at. */
export const hitAt = (n: MockNode, hitS: number) => n.startedAt! + (hitS - n.offset!) / n.playbackRate.value;
export const gainAt = (n: MockNode, t: number) => valueAt(n.gain, t);
/** Samples at 48 kHz: silence, then a slide from `onsetS`, then full level from `hitS`. */
export function slideThenHit(onsetS: number, hitS: number): Float32Array {
  const pcm = new Float32Array(Math.round((hitS + 0.05) * 48000));
  pcm.fill(0.05, Math.round(onsetS * 48000));
  pcm.fill(1, Math.round(hitS * 48000));
  return pcm;
}
export const voiceGain = (n: MockNode) => n.outputs[0].gain.value;
export const musicBus = () => loops().at(-1)!.outputs[0].outputs[0];

export function appStateHandler(): (state: string) => void {
  const calls = jest.mocked(AppState.addEventListener).mock.calls.filter(([event]) => event === 'change');
  return calls.at(-1)![1] as (state: string) => void;
}

// Async, so event()'s microtask flush runs at each timer's own time, as on a device; the sync form stamps them all at the window's end.
export const settle = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

export const hapticCalls = () => turboHapticsState().calls;
export const haptics = () => hapticCalls().map((c) => c.type);

const hosted = new WeakSet<object>();

/** Stands in for `MusicHost`: opens each deck the engine asks for, a turn later. Pass the registry's own store. */
export function hostMusic(store: typeof import('@/lib/device/deckStore')): void {
  if (hosted.has(store)) return;
  hosted.add(store);
  const opened = new Set<number>();
  const open = () => {
    for (const deck of store.mountedDecks()) {
      if (opened.has(deck.key) || !deck.uri) continue;
      opened.add(deck.key);
      void Promise.resolve().then(() => deck.ready(mediaElement(deck.uri) as never, 60));
    }
  };
  store.subscribeDecks(open);
  open();
}

/** `host: false` for a test that renders the real `MusicHost`. */
export async function bootFeedback({ host = true } = {}): Promise<void> {
  if (host) hostMusic(require('@/lib/device/deckStore'));
  const feedback = require('@/lib/device/feedback') as typeof import('@/lib/device/feedback');
  feedback.resetFeedback();
  await act(() => feedback.startFeedback());
  require('../mocks/audioApi').newEpoch();
  hapticCalls().length = 0;
}
