import { useEffect, useState, useSyncExternalStore } from "react";
import { event } from "@/lib/device/feedback";
import type { Moment } from "@/lib/device/moments";
import { DIAGNOSTICS, diag } from "@/lib/diagnostics";
import { Hold, LATE_SOUND_MS } from "@/lib/tokens";

type Anchor = "landing" | "handoff";
/** The latest throw. */
export interface InTheAir {
  /** performance.now() ms of its reported contact; null before the first flight, and until a new throw reports. */
  landsAt: number | null;
  /** Its end + Hold.land: when the turn passes (the mockup's gap). */
  handsOffAt: number | null;
  /** True from a throw's commit until landsAt has passed. */
  inFlight: boolean;
}
/** A store, not state: a throw's start and landing change nothing the table itself draws. */
export interface TableTimeline {
  air(): InTheAir;
  subscribe(told: () => void): () => void;
  moment(m: Moment, anchor?: Anchor, afterMs?: number): void;
  awaitFlight(key: string): void;
  /** A taken trick is still on its way: the turn passes no sooner than `untilMs`. */
  holdTurn(untilMs: number): void;
  /** Read at call time, for an effect of the commit that held it. */
  turnHeldUntil(): number;
  /** A throw has been taken whose flight has yet to report. */
  pending(): boolean;
  flightStarted(key: string, landsAt: number, endsAt: number): void;
  /** A flight that will never start: its held moments are never sent. */
  drop(key: string): void;
  flush(): void;
  /** The table is gone. */
  stop(): void;
}

type Batch = Map<string, { anchor: Anchor; after: number; moments: Moment[] }>;
interface Times {
  landsAt: number;
  handsOffAt: number;
}

function send(batch: Batch, times: Times | null, turnHeld: number, strict: boolean): void {
  const now = performance.now();
  for (const { anchor, after, moments } of batch.values()) {
    const base = times === null ? now : anchor === "landing" ? times.landsAt : times.handsOffAt;
    const at = (anchor === "handoff" ? Math.max(base, turnHeld) : base) + after;
    if (strict && at < now - LATE_SOUND_MS) {
      if (DIAGNOSTICS) diag({ k: "dropped", t: now, name: moments.map((m) => m.kind).join("+") });
      continue;
    }
    event(moments, Math.max(now, at));
  }
}

function createTimeline(): TableTimeline {
  let queued: Batch = new Map();
  const held = new Map<string, Batch>();
  const listeners = new Set<() => void>();
  let awaiting: string | null = null;
  let sent: Times | null = null;
  let turnHeld = 0;
  let times: Times | null = null;
  let landed = true;
  let landing: ReturnType<typeof setTimeout> | undefined;
  let air: InTheAir = { landsAt: null, handsOffAt: null, inFlight: false };

  const tell = () => {
    air = { landsAt: times?.landsAt ?? null, handsOffAt: times?.handsOffAt ?? null, inFlight: awaiting !== null || !landed };
    listeners.forEach((told) => told());
  };
  const fly = (next: Times | null) => {
    clearTimeout(landing);
    times = next;
    landed = next === null;
    if (next === null) return;
    landing = setTimeout(() => {
      landed = true;
      tell();
    }, Math.max(0, next.landsAt - performance.now()));
  };

  return {
    air: () => air,
    subscribe: (told) => {
      listeners.add(told);
      return () => void listeners.delete(told);
    },
    moment: (m, anchor = "landing", afterMs = 0) => {
      const key = `${anchor}+${afterMs}`;
      const slot = queued.get(key) ?? { anchor, after: afterMs, moments: [] };
      slot.moments.push(m);
      queued.set(key, slot);
    },
    awaitFlight: (key) => {
      awaiting = key;
      fly(null);
      tell();
    },
    holdTurn: (untilMs) => {
      turnHeld = untilMs;
    },
    turnHeldUntil: () => turnHeld,
    pending: () => awaiting !== null,
    flightStarted: (key, landsAt, endsAt) => {
      sent = { landsAt, handsOffAt: endsAt + Hold.land };
      const batch = held.get(key);
      held.delete(key);
      if (batch) send(batch, sent, turnHeld, true);
      if (awaiting === key) awaiting = null;
      fly(sent);
      tell();
    },
    drop: (key) => {
      held.delete(key);
      if (awaiting !== key) return;
      awaiting = null;
      tell();
    },
    flush: () => {
      if (queued.size === 0) return;
      const batch = queued;
      queued = new Map();
      if (awaiting !== null) held.set(awaiting, batch);
      else send(batch, sent, turnHeld, false);
    },
    stop: () => clearTimeout(landing),
  };
}

/**
 * A commit's moments go out as one `event` per anchor, at the flight's reported times. Only a
 * batch that waited for its flight can be late: a JS stall past its landing drops it rather than
 * sounding it late. A later commit's moments are never earlier than now.
 */
export function useTableTimeline(): TableTimeline {
  const [timeline] = useState(createTimeline);
  useEffect(() => timeline.stop, [timeline]);
  return timeline;
}

/** What `read` makes of the latest throw: it draws again only when that changes, so read no more of it than is shown. */
export function useAir<T extends number | boolean | null>({ air, subscribe }: Pick<TableTimeline, "air" | "subscribe">, read: (air: InTheAir) => T): T {
  const now = () => read(air());
  return useSyncExternalStore(subscribe, now, now);
}
