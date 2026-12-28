import { useEffect, useState } from "react";

export interface Chunk<T extends object> {
  /** What has arrived, if it has. */
  current: () => T | null;
  /** Resolves once it is in; asks again after a failure. */
  load: () => Promise<T>;
}

/** How long a preload may wait for the page to go idle before it is fetched anyway. */
const PRELOAD_BY_MS = 2_000;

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
  callOff = whenIdle(() => {
    callOff = null;
    load().catch(() => {});
  });
  return { current: () => loaded, load };
}

/** `wanted`'s contents once they are in, and whether asking for them has failed. */
export function useChunk<T extends object>(wanted: Chunk<T>): { loaded: T | null; failed: boolean } {
  const [state, setState] = useState<{ loaded: T | null; failed: boolean }>(() => ({ loaded: wanted.current(), failed: false }));
  const settled = state.loaded !== null || state.failed;
  useEffect(() => {
    if (settled) return;
    let live = true;
    wanted.load().then(
      (loaded) => live && setState({ loaded, failed: false }),
      () => live && setState({ loaded: null, failed: true })
    );
    return () => {
      live = false;
    };
  }, [settled, wanted]);
  return state;
}
