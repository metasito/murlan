import { liveMatchAwake, type LiveMatchAwake, type ScreenLock } from "./keepAwakeShared";

// The browser's own wake lock, rather than expo-keep-awake's wrapper around
// it, and downloaded on demand (keepAwakeChunk.ts): a screen is only ever
// kept awake at a live table, so neither the lock nor the pump that drives
// it belongs in the web first load. Sentinels are held by tag, as the
// shared pump expects.
const held = new Map<string, WakeLockSentinel>();
const listeners = new Map<string, () => void>();

const lock: ScreenLock = {
  take: async (tag) => {
    if (!navigator.wakeLock) throw new Error("no wake lock in this browser");
    const sentinel = await navigator.wakeLock.request("screen");
    held.set(tag, sentinel);
    sentinel.addEventListener("release", () => {
      // A release we asked for is already forgotten; only the browser
      // taking the lock back is news.
      if (held.get(tag) !== sentinel) return;
      held.delete(tag);
      listeners.get(tag)?.();
    });
  },
  release: async (tag) => {
    const sentinel = held.get(tag);
    held.delete(tag);
    await sentinel?.release();
  },
  onRelease: (tag, released) => {
    listeners.set(tag, released);
    return () => {
      if (listeners.get(tag) === released) listeners.delete(tag);
    };
  },
};

export const browserLiveMatchAwake = (): LiveMatchAwake => liveMatchAwake(lock);
