// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";

/** One window counting down: `since` is when it last started running, null while held or ended. */
export interface Countdown {
  key: string;
  /** Its whole length, the longest it was told of. */
  totalMs: number;
  /** What was left of it when it was last told. */
  toldMs: number;
  ranMs: number;
  since: number | null;
  expired: boolean;
}

/** The window after `i`: a new key starts it over, a new length under the same key is what is left of it now, a hold freezes what has run, and it ends once. */
export function countdownStep(
  c: Countdown | undefined,
  i: { key: string; running: boolean; now: number; toldMs: number }
): Countdown {
  const toldMs = Number.isFinite(i.toldMs) ? Math.max(0, i.toldMs) : 0;
  if (!c || c.key !== i.key || c.toldMs !== toldMs) {
    const totalMs = c?.key === i.key ? Math.max(c.totalMs, toldMs) : toldMs;
    return { key: i.key, totalMs, toldMs, ranMs: totalMs - toldMs, since: i.running ? i.now : null, expired: toldMs === 0 };
  }
  if (c.expired) return c;
  const ranMs = c.ranMs + (c.since === null ? 0 : i.now - c.since);
  if (!i.running) return c.since === null ? c : { ...c, ranMs, since: null };
  if (ranMs >= c.totalMs) return { ...c, ranMs: c.totalMs, since: null, expired: true };
  return c.since === null ? { ...c, since: i.now } : c;
}

export function remainingMs(c: Countdown, now: number): number {
  return Math.max(0, c.totalMs - c.ranMs - (c.since === null ? 0 : now - c.since));
}

/** A window as its readers see it: a new identity on each start, hold and resume, none in between. */
export interface CountdownClock {
  key: string;
  /** Its whole length, however often what is left of it was told again. */
  seconds: number;
  /** What it was last told is left: a new one is a new identity, for readers to count on from. */
  told: number;
  counting: boolean;
  elapsedMs: () => number;
}

/**
 * The one owner of a window: the chip and the ring read the clock it returns and only it steps the
 * window, so their key, hold and expiry cannot disagree. It never re-renders its owner by itself.
 * `onExpire` fires once per window, never while held.
 *
 * A window is its `resetKey`: a new `seconds` under the same key is the same window re-synced, so
 * it counts on from there while its whole length, and with it the ring's share and the chip's sound,
 * carry on.
 */
export function useCountdown(o: {
  seconds: number;
  resetKey: string;
  running: boolean;
  held?: boolean;
  onExpire?: () => void;
  now?: () => number;
}): CountdownClock {
  const { seconds: told, resetKey, onExpire, now = Date.now } = o;
  const toldMs = told * 1000;
  const counting = o.running && !o.held;
  const expires = onExpire !== undefined;
  const key = resetKey;
  const [whole, setWhole] = useState({ key, seconds: told });
  if (whole.key !== key || told > whole.seconds) setWhole({ key, seconds: told });
  const { seconds } = whole;
  const state = useRef<Countdown | undefined>(undefined);
  const expire = useEffectEvent(() => onExpire?.());

  // A layout effect, so the window has stepped before any reader's passive effect asks it.
  useLayoutEffect(() => {
    const step = (running: boolean) => {
      const was = state.current;
      const at = now();
      state.current = countdownStep(was, { key, running, now: at, toldMs });
      return { ended: state.current.expired && was?.key === key && !was.expired, ms: remainingMs(state.current, at) };
    };
    let id: ReturnType<typeof setTimeout> | undefined;
    const settle = ({ ended, ms }: { ended: boolean; ms: number }) => {
      if (ended) expire();
      else if (counting && expires && !state.current?.expired) id = setTimeout(() => settle(step(true)), ms);
    };
    settle(step(counting));
    return () => {
      clearTimeout(id);
      step(false);
    };
  }, [key, counting, expires, toldMs, now]);

  const elapsedMs = useCallback(() => {
    const c = state.current;
    return c && c.key === key ? c.totalMs - remainingMs(c, now()) : 0;
  }, [key, now]);
  return useMemo(() => ({ key, seconds, told, counting, elapsedMs }), [key, seconds, told, counting, elapsedMs]);
}

/** The whole seconds a window shows with `ms` left: rounded up, so it reads 0 only once it has ended. */
export function wholeSeconds(ms: number): number {
  return Math.ceil(ms / 1000);
}

/** Whole seconds left in `clock`, re-rendering only its reader on each whole second of what remains, and only while `on`. A reader that shows only the last seconds passes `from`, the count it still shows nothing at: more than that reads as `from`, and re-renders nothing. */
export function useSecondsLeft(clock: CountdownClock, on = true, from = Infinity): number {
  // A new window shows full in the same render, so its first frame is never the last one's remainder.
  const full = Math.min(wholeSeconds(clock.seconds * 1000), from);
  const [shown, setShown] = useState({ key: clock.key, left: full });
  if (shown.key !== clock.key) setShown({ key: clock.key, left: full });
  useEffect(() => {
    if (clock.seconds === 0) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const ms = Math.max(0, clock.seconds * 1000 - clock.elapsedMs());
      const left = Math.min(wholeSeconds(ms), from);
      setShown((s) => (s.key === clock.key && s.left === left ? s : { key: clock.key, left }));
      if (on && clock.counting && ms > 0) id = setTimeout(tick, ms % 1000 || 1000);
    };
    tick();
    return () => clearTimeout(id);
  }, [clock, on, from]);
  return shown.left;
}
