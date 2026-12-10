import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { ViewInstance } from "react-native";
import { makeMutable, useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import orientation from "@/modules/murlan-orientation";
import type { DiagRow } from "./types";
import type { LampSide, Pixels } from "./lampLegibility";

export type { DiagRow, DiagRows } from "./types";

export const DIAGNOSTICS = process.env.EXPO_PUBLIC_DIAGNOSTICS === "1";

/** How many times the felt canvas drew, and how many frames the rig stepped, of them at rest, read by the bench (rule 51); null outside diagnostics. */
export const FeltDraws = DIAGNOSTICS
  ? { felt: makeMutable(0), frames: makeMutable(0), rested: makeMutable(0) }
  : null;

function useCountedDraws(inputs: readonly Pick<SharedValue<unknown>, "value">[]): void {
  const count = FeltDraws!.felt;
  // Skia redraws a canvas once in each frame any shared value it was given changes, from a mapper over them as this one is, and again on each commit that re-records it.
  useAnimatedReaction(
    () => inputs.map((input) => {
      "worklet";
      return input.value;
    }),
    (_now, before) => {
      if (before !== null) count.value += 1;
    },
  );
  useEffect(() => {
    count.set(count.get() + 1);
  });
}

/** Counts every draw of the felt canvas, whose animated props are `inputs`, into `FeltDraws`; nothing outside diagnostics. */
export const useCanvasDraws: (inputs: readonly Pick<SharedValue<unknown>, "value">[]) => void = DIAGNOSTICS ? useCountedDraws : () => {};

const recorder: { push(row: DiagRow): void; hold?(on: boolean): void } | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the recorder
  process.env.EXPO_PUBLIC_DIAGNOSTICS === "1" ? require("./recorder").recorder : null;

export function diag(row: DiagRow): void {
  recorder?.push(row);
}

const turnLag: typeof import("./turnLag").turnLag | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the store
  process.env.EXPO_PUBLIC_DIAGNOSTICS === "1" ? require("./turnLag").turnLag : null;

type TurnClock = { seconds: number; counting: boolean; elapsedMs: () => number };

function useTurnWindow(clock: TurnClock, name: string | undefined): void {
  useEffect(() => {
    if (name !== undefined) turnLag!.window(name, clock.counting ? Date.now() + clock.seconds * 1000 - clock.elapsedMs() : null);
  }, [clock, name]);
}

/** Files the window `clock` runs for `name`, the seat on the clock, for `turnLagAutoPassed`; nothing outside diagnostics. */
export const useTurnLag: (clock: TurnClock, name: string | undefined) => void =
  DIAGNOSTICS ? useTurnWindow : () => {};

/** Records how long `name`'s turn chip still had to run when the server's auto-pass for that turn landed. */
export function turnLagAutoPassed(name: string): void {
  const ms = turnLag?.autoPassed(name, Date.now());
  if (ms != null) diag({ k: "turnLag", t: performance.now(), ms });
}

export function holdRecorder(on: boolean): void {
  recorder?.hold?.(on);
}

export function jsFromWall(): (wall: number) => number {
  const offset = performance.now() - Date.now();
  return (wall) => wall + offset;
}

export interface TableAnchors {
  width: number;
  height: number;
  /** Each seat's anchor, in the felt box's points. */
  anchors: Readonly<Record<LampSide, { x: number; y: number }>>;
}

export interface BenchHandles {
  cardPress?: (id: string) => void;
  feltSnapshot?: () => Promise<Pixels | null>;
  feltOpaque?: (on: boolean) => void;
  lampFreeze?: (amount: number) => void;
  tableAnchors?: () => TableAnchors;
}

export const benchHandles: BenchHandles = {};

export function useBenchHandle<K extends keyof BenchHandles>(name: K, fn: NonNullable<BenchHandles[K]>): void {
  useEffect(() => {
    if (!DIAGNOSTICS) return;
    benchHandles[name] = fn;
    return () => {
      if (benchHandles[name] === fn) delete benchHandles[name];
    };
  }, [name, fn]);
}

export const ORIENTATION_ROW_MS = 1000;

export function useOrientationRows(w: number, h: number): void {
  const rn = useRef({ w, h });
  useEffect(() => {
    rn.current = { w, h };
  }, [w, h]);
  useEffect(() => {
    if (!DIAGNOSTICS) return;
    const id = setInterval(() => {
      const row = (native: Record<string, unknown> | null, error?: string) =>
        diag({ k: "orientation", t: performance.now(), rn: rn.current, native, ...(error ? { error } : {}) });
      if (!orientation) return row(null);
      orientation.snapshot().then((s) => row(s), (e: unknown) => row(null, String(e)));
    }, ORIENTATION_ROW_MS);
    return () => clearInterval(id);
  }, []);
}

export const RING_PROBE_MS = 250;

let ringProbeOn = false;
const ringProbeListeners = new Set<() => void>();
const ringProbeState = () => ringProbeOn;

function subscribeRingProbe(listener: () => void): () => void {
  ringProbeListeners.add(listener);
  return () => ringProbeListeners.delete(listener);
}

export function setRingProbe(on: boolean): void {
  ringProbeOn = on;
  for (const listener of ringProbeListeners) listener();
}

export function useRingProbe(name: string): RefObject<ViewInstance | null> {
  const ref = useRef<ViewInstance>(null);
  const on = useSyncExternalStore(subscribeRingProbe, ringProbeState, ringProbeState);
  useEffect(() => {
    if (!DIAGNOSTICS || !on) return;
    const id = setInterval(
      () => ref.current?.measureInWindow((x, y) => diag({ k: "ring", t: performance.now(), name, x, y })),
      RING_PROBE_MS
    );
    return () => clearInterval(id);
  }, [name, on]);
  return ref;
}
