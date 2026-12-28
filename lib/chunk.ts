import { useEffect, useState } from "react";

export interface Chunk<T extends object> {
  /** What has arrived, if it has. */
  current: () => T | null;
  /** Resolves once it is in; asks again after a failure. */
  load: () => Promise<T>;
}

/** How long a preload may wait for the page to go idle before it is fetched anyway. */
const PRELOAD_BY_MS = 2_000;

let clear: Promise<unknown> | null = null;
/** Keeps every preload not begun yet off the line until this settles: what is on screen first needs it more. Asking for a chunk outright does not wait. */
export function preloadAfter(settles: Promise<unknown>): void {
  clear = settles.catch(() => {});
}

/** Settles once preloads may begin. */
export const lineClear = async (): Promise<void> => void (await clear);

type IdleHost = {
  requestIdleCallback?: (run: () => void, options: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/** Runs `run` at idle time, by the deadline at the latest; the answer calls it off. */
export function whenIdle(run: () => void): () => void {
  const host = globalThis as IdleHost;
  if (host.requestIdleCallback) {
    const id = host.requestIdleCallback(run, { timeout: PRELOAD_BY_MS });
    return () => host.cancelIdleCallback?.(id);
  }
  const id = setTimeout(run, PRELOAD_BY_MS);
  return () => clearTimeout(id);
}

/**
 * Nothing is downloaded as the chunk is made, so it stays out of the first
 * load: it is fetched at idle time, so what a player opens is usually
 * waiting, and asking for it outright fetches it at once.
 */
export function chunk<T extends object>(download: () => Promise<T>): Chunk<T> {
  let loaded: T | null = null;
  let coming: Promise<T> | null = null;
  let callOff: (() => void) | null = null;
  const load = (): Promise<T> => {
    callOff?.();
    callOff = null;
    try {
      return (coming ??= download().then(
        (got) => (loaded = got),
        (error: unknown) => {
          coming = null;
          throw error;
        }
      ));
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const preload = () => void load().catch(() => {});
  callOff = whenIdle(() => {
    callOff = null;
    // Read as it fires: chunks are made as the app is read, before anything can have asked them to wait.
    if (!clear) return preload();
    void clear.then(() => {
      if (!coming) callOff = whenIdle(preload);
    });
  });
  return { current: () => loaded, load };
}

/** `wanted`'s contents once they are in, and whether asking for them has failed: until the line comes back, when they are asked for again. */
export function useChunk<T extends object>(wanted: Chunk<T>): { loaded: T | null; failed: boolean } {
  const [state, setState] = useState<{ loaded: T | null; failed: boolean }>(() => ({ loaded: wanted.current(), failed: false }));
  const settled = state.loaded !== null || state.failed;
  useEffect(() => {
    if (settled) return;
    let live = true;
    // A line that came back while this was asked for came back too soon to help it: one more try.
    let back = false;
    const heard = () => void (back = true);
    const ask = (): void =>
      void wanted.load().then(
        (loaded) => live && setState({ loaded, failed: false }),
        () => {
          if (!live) return;
          if (!back) return setState({ loaded: null, failed: true });
          back = false;
          ask();
        }
      );
    globalThis.addEventListener?.("online", heard);
    ask();
    return () => {
      live = false;
      globalThis.removeEventListener?.("online", heard);
    };
  }, [settled, wanted]);
  useEffect(() => {
    if (!state.failed) return;
    const again = () => setState({ loaded: null, failed: false });
    globalThis.addEventListener?.("online", again);
    return () => globalThis.removeEventListener?.("online", again);
  }, [state.failed]);
  return state;
}
