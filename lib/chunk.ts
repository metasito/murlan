import { useEffect, useState } from "react";

export interface Chunk<T extends object> {
  /** What has arrived, if it has. */
  current: () => T | null;
  /** Resolves once it is in; asks again after a failure. */
  load: () => Promise<T>;
}

/** Asked for as the app starts, once its first load has run, so what a player opens is usually waiting. */
export function chunk<T extends object>(download: () => Promise<T>): Chunk<T> {
  let loaded: T | null = null;
  let coming: Promise<T> | null = null;
  const load = () =>
    (coming ??= download().then(
      (got) => (loaded = got),
      (error: unknown) => {
        coming = null;
        throw error;
      }
    ));
  load().catch(() => {});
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
