import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { ViewInstance } from "react-native";
import orientation from "@/modules/murlan-orientation";
import type { DiagRow } from "./types";

export type { DiagRow, DiagRows } from "./types";

export const DIAGNOSTICS = process.env.EXPO_PUBLIC_DIAGNOSTICS === "1";

const recorder: { push(row: DiagRow): void; hold?(on: boolean): void } | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would ship the recorder
  process.env.EXPO_PUBLIC_DIAGNOSTICS === "1" ? require("./recorder").recorder : null;

const watchers = new Set<(row: DiagRow) => void>();

export function diag(row: DiagRow): void {
  recorder?.push(row);
  for (const watch of watchers) watch(row);
}

/** Every row from now on, for figures the phone works out itself; the answer ends it. */
export function watchRows(watch: (row: DiagRow) => void): () => void {
  watchers.add(watch);
  return () => void watchers.delete(watch);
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

export interface BenchHandles {
  cardPress?: (id: string) => void;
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

function benchSwitch() {
  let on = false;
  const listeners = new Set<() => void>();
  const state = () => on;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    set(to: boolean) {
      on = to;
      for (const listener of listeners) listener();
    },
    useOn: () => useSyncExternalStore(subscribe, state, state),
  };
}

const ringProbe = benchSwitch();
export const setRingProbe = ringProbe.set;

const effectsOff = benchSwitch();
export const setEffectsOff = effectsOff.set;
/** The bench plays the table without its effects layer; never outside diagnostics. */
export const useEffectsOff: () => boolean = DIAGNOSTICS ? effectsOff.useOn : () => false;

export function useRingProbe(name: string): RefObject<ViewInstance | null> {
  const ref = useRef<ViewInstance>(null);
  const on = ringProbe.useOn();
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
