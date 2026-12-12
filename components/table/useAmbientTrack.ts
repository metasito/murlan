import { useLayoutEffect, useRef } from "react";
import { afterFrames, ambientPlace, steerAmbient } from "@/lib/motion";
import type { GlossTracks } from "./glossTrackStore";
import { DRIFT_CHECK_MS, placeOf, steering, type EndTrack } from "./restEnds";

/** Frames a mounted track may take to start before it is given up. */
const START_WAIT_FRAMES = 30;

export interface AmbientTrackCalls {
  /** The track is spent or its animation is gone: bake another. */
  onRebake(): void;
  /** The animation never started. */
  onGiveUp(): void;
  /** The animation exists and stands where the rig is; called each time a track starts. */
  onStart?(): void;
  /** True while the drift check should leave the animation alone: the gloss is drawn by the backs while the lamp is live. */
  holdsOff?(): boolean;
}

/**
 * Holds the CSS animations of `elements` to the rig while `track` plays: moves them to the rig's place the frame they exist, steers them
 * back when the light is off, holds them while the table is halted, and gives up a track that never starts. A null `track` is none.
 */
export function useAmbientTrack(elements: () => Element[], track: EndTrack | null, tracks: Pick<GlossTracks, "rig" | "halted" | "onHalt">, calls: AmbientTrackCalls): void {
  const latest = useRef({ elements, calls });
  useLayoutEffect(() => {
    latest.current = { elements, calls };
  });
  useLayoutEffect(() => {
    if (!track) return;
    const elementsNow = () => latest.current.elements();
    const steer = (to: { place: number } | { paused: boolean }) => elementsNow().forEach((e) => steerAmbient(e, to));
    // A hidden page or a paused table steps no rig while its animation keeps the clock: hold it, and put it where the rig is on return.
    const standOrPlay = () => {
      if (tracks.halted()) steer({ paused: true });
      else {
        steer({ place: placeOf(track, tracks.rig.clock()) });
        steer({ paused: false });
      }
    };
    // The animation starts when the commit does, not when the track was baked: it is moved to where the rig is the frame it exists.
    let started = false;
    let cancel = () => {};
    const start = (left: number) => {
      const first = elementsNow()[0];
      if (first && ambientPlace(first) !== null) {
        started = true;
        // Not `standOrPlay`: a fresh animation already runs, and `play()` would release one a test harness holds.
        if (tracks.halted()) steer({ paused: true });
        else steer({ place: placeOf(track, tracks.rig.clock()) });
        return latest.current.calls.onStart?.();
      }
      if (left > 1) cancel = afterFrames(1, () => start(left - 1));
      else latest.current.calls.onGiveUp();
    };
    cancel = afterFrames(2, () => start(START_WAIT_FRAMES));
    // The rig steps at most `MAX_DT` a frame, so a page that stalls runs it behind the clock the animation keeps: hold them together.
    const check = setInterval(() => {
      const first = elementsNow()[0];
      if (!started || !first || latest.current.calls.holdsOff?.() || tracks.halted()) return;
      const next = steering(track, ambientPlace(first), tracks.rig.clock());
      if (next.kind === "rebake") latest.current.calls.onRebake();
      else if (next.kind === "steer") steer({ place: next.place });
    }, DRIFT_CHECK_MS);
    const unhalt = tracks.onHalt(standOrPlay);
    return () => {
      cancel();
      clearInterval(check);
      unhalt();
    };
  }, [track, tracks]);
}
