import { useEffect, useRef } from "react";
import { AppState } from "react-native";

/** The platform's screen lock, by tag: taken, released, and heard when the platform takes it back. */
export interface ScreenLock {
  take: (tag: string) => Promise<void>;
  release: (tag: string) => Promise<void>;
  onRelease: (tag: string, released: () => void) => () => void;
}

/** A live match's hold on the screen: told whether the match is live, and let go for good. */
export interface LiveMatchAwake {
  set: (live: boolean) => void;
  dispose: () => void;
}

let tags = 0;

/**
 * Keeps the screen awake while a match is live and the app in front, and at
 * no other time: released at round-over, on leaving the table, and whenever
 * the app goes to the background, and taken again on return to a live match.
 * A screen left on over a menu or a finished round is battery spent on
 * nothing; a screen sleeping mid-round is a turn missed.
 *
 * Takes and releases are serialized through one pump: on web, taking
 * resolves only after the browser grants the wake lock and stores it by
 * tag, so a release issued in between would throw, be swallowed, and leak
 * the lock past round-over. Every release waits for the take it undoes,
 * and a refused take leaves nothing held, so the next apply retries.
 */
export function liveMatchAwake(lock: ScreenLock): LiveMatchAwake {
  const tag = `live-match-${++tags}`;
  let live = false;
  let wanted = false;
  let active = false;
  let pumping = false;

  const pump = async (): Promise<void> => {
    if (pumping) return;
    pumping = true;
    try {
      while (wanted !== active) {
        // A platform without a wake lock refuses; the match plays on.
        if (wanted) {
          await lock.take(tag);
          active = true;
        } else {
          await lock.release(tag);
          active = false;
        }
      }
    } catch {
      // Refused or already gone: nothing is held on our word alone,
      // and the next apply (foreground, new round) tries again.
      if (!wanted) active = false;
    }
    pumping = false;
  };

  const apply = () => {
    wanted = live && AppState.currentState === "active";
    void pump();
  };
  const sub = AppState.addEventListener("change", apply);
  // The platform can take the lock back itself (tab hidden, OS policy);
  // if the match still wants it, take it again rather than believing held.
  // A lock that cannot even be heard from must not take the table down.
  let unhear = () => {};
  try {
    unhear = lock.onRelease(tag, () => {
      if (!wanted) return;
      active = false;
      void pump();
    });
  } catch {
    // Heard from nowhere: the pump still takes and releases on apply.
  }

  return {
    set: (next) => {
      live = next;
      apply();
    },
    dispose: () => {
      sub.remove();
      unhear();
      wanted = false;
      void pump();
    },
  };
}

export function useLiveMatchAwake(live: boolean, lock: ScreenLock): void {
  const held = useRef<LiveMatchAwake | null>(null);
  useEffect(() => {
    if (held.current === null) held.current = liveMatchAwake(lock);
    held.current.set(live);
  }, [live, lock]);
  useEffect(
    () => () => {
      held.current?.dispose();
      held.current = null;
    },
    []
  );
}
