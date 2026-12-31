// server/store/presence.ts — where each account is connected and which table its socket sits at,
// kept as state in Redis (ADR 0014, decision 8).
import { randomUUID } from "node:crypto";
import { logger } from "../shared/logger.ts";
import { track } from "../shared/inFlight.ts";
import { presenceSweepsFailed } from "../shared/metrics.ts";
import { currentKeyspace, instanceId, openRedis, WatchError, type RedisClient } from "./redis.ts";
import { DRAINING_SPREAD_MS } from "../../lib/reconnectDelay.ts";
import { now } from "../http/clock.ts";

export const HEARTBEAT_MS = 3_000;
/** How often this instance fills its entries Redis lost: every beat. */
export const PRESENCE_HEAL_MS = HEARTBEAT_MS;
/** The most entries one heal read asks Redis for, so a large instance never holds Redis for long. */
export const HEAL_CHUNK = 500;

/** `entries` in pieces of at most HEAL_CHUNK, in order; none still makes one piece. */
export function healChunks<T>(entries: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < entries.length; i += HEAL_CHUNK) chunks.push(entries.slice(i, i + HEAL_CHUNK));
  return chunks.length > 0 ? chunks : [[]];
}
export const INSTANCE_TTL_MS = 10_000;
/** How long after `leave()` its accounts' entries are left unswept: the drain's reconnect spread, and a beat for the reconnect itself. */
export const LEAVING_MS = DRAINING_SPREAD_MS + HEARTBEAT_MS;
/** How long a left instance's leaving time is kept for a sweep that comes late; the final sweep deletes it. */
const LEFT_KEPT_MS = 24 * 60 * 60 * 1000;
/** Accounts a sweep claims per transaction, so a large dead instance never holds the sweeper past its own TTL. */
const SWEEP_BATCH = 100;
/** How often a guarded transaction is tried again after its key moved or its link reconnected. */
const GUARD_ATTEMPTS = 5;
/** How long a departure's own report waits before reading its entry a second time. */
const REPORT_RETRY_MS = 250;
/**
 * How long a social counter outlives its last change: 90 days, far past the 30-day
 * session, so a version a client still holds is never compared against a restarted
 * count in practice; short enough that one key per account ever does not accumulate
 * for ever. Refreshed by every bump, so only an account with no social change for
 * this long loses its counter, and the epoch half of its version is untouched either way.
 */
export const SOCIAL_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export interface Located {
  instance: string;
  socket: string;
  /** Only when asked for: the room this socket is seated in, or null. */
  table?: string | null;
}

export interface PresenceStore {
  readonly id: string;
  /** The newest connection wins: an account holds one socket (`server/CLAUDE.md`). Never rejects. */
  record(userId: string, socketId: string): void;
  /**
   * Only while the entry still names this socket: a replacement's, written since, stays. Never
   * rejects. True once `leave()`'s mark has landed, when the store reports the departure through
   * `onLost`: a peer's sweep once LEAVING_MS has passed, or this instance at once if the entry is
   * already gone. The caller then announces nothing itself.
   */
  forget(userId: string, socketId: string): boolean;
  seat(socketId: string, roomId: string): void;
  unseat(socketId: string): void;
  /**
   * Where each account is connected, for accounts whose instance is alive; anyone else is
   * offline and absent, a leaving instance's included. Rejects while Redis is unreachable.
   */
  locate(userIds: readonly string[], opts?: { tables?: boolean }): Promise<Map<string, Located>>;
  /**
   * Of `userIds`, those a friend is shown as online: `locate`'s, and those a left instance handed to the sweep and
   * whose offline notice has not gone yet, which the sweep that clears their entry sends. Read by
   * the same reader as `locate`. Rejects while Redis is unreachable.
   */
  shownOnline(userIds: readonly string[]): Promise<Set<string>>;
  /** How many other instances are alive. Rejects while Redis is unreachable. */
  livePeers(): Promise<number>;
  /** The other instances alive now. Rejects while Redis is unreachable. */
  liveInstances(): Promise<string[]>;
  /** Refreshes this instance's liveness, then clears up after every instance that has none. */
  beat(): Promise<void>;
  /**
   * Called with the accounts this instance cleared from an instance with no liveness, each exactly
   * once cluster-wide: a crashed one's, or a left one's once LEAVING_MS has passed; and with an
   * account whose socket went after this instance's `leave()` once its entry was already gone.
   * `leftAt` is when a left instance left, and null for a crash or one whose leave time has expired;
   * then `connectedAt` says when each entry was written, the latest the store knows them there.
   * `seats` names the room each swept socket was still seated in, unless its instance left, whose
   * own disconnects dropped them; an account that reconnected elsewhere before the sweep is not in
   * `userIds`, but its old socket's seat is, with that connect's stamp in `connectedAt`. The sweep cannot tell a crash from a lapse: a stalled instance's,
   * or every instance's through a Redis partition, whose sockets are still open and whose next beat
   * puts the seats back.
   */
  onLost(handler: LostHandler): void;
  /** Called with this instance's accounts once it has put back what a sweep, during its lapse, took. */
  onRestored(handler: (userIds: string[]) => void): void;
  /**
   * Called once cluster-wide, on the instance whose sweep removed it, with an instance that has no
   * liveness: a crashed one, or a left one once LEAVING_MS has passed, whether it held accounts or not.
   */
  onGone(handler: (instance: string) => void): void;
  /** Whether the account's app says it is out of sight; a new connection is in sight until it says otherwise. Never rejects. */
  setHidden(userId: string, hidden: boolean): void;
  /** Never rejects: unknown reads as in sight. */
  isHidden(userId: string): Promise<boolean>;
  /** True for the first caller per friend and room in INVITE_PUSH_GAP_MS while the friend is under INVITE_PUSHES_MAX, across instances. Never rejects: unknown is true. */
  claimInvitePush(userId: string, roomId: string): Promise<boolean>;
  /** Keeps an account that left a match by choice out of quick match for `ms`. Never rejects. */
  holdBack(userId: string, ms: number): Promise<void>;
  /** How long of that wait is left, 0 for none. Never rejects: unknown is none. */
  heldBackMs(userId: string): Promise<number>;
  /** Marks each account's friend and invite lists as changed. Never rejects; a failed mark is retried on the beat. */
  bumpSocial(userIds: readonly string[]): void;
  /** What the account's lists were last marked with; null when that cannot be known. Rejects while Redis is unreachable. */
  social(userId: string): Promise<string | null>;
  /** How long ago the account's lists were last marked; null when no mark is held. Rejects while Redis is unreachable. */
  socialAgeMs(userId: string): Promise<number | null>;
  /**
   * Stops reading as alive at once, for a graceful stop: peers stop waiting on it. A socket that
   * goes once the mark has landed keeps its entry, shown online to friends, and a peer's sweep
   * reports it lost once LEAVING_MS has passed, unless a reconnect elsewhere replaced it. Resolves
   * when the mark has landed or failed; never rejects.
   */
  leave(): Promise<void>;
  /** From now on sweeps no peer, for a graceful stop: what a dead one owned is left to an instance that stays to wake it. */
  quiesce(): void;
  close(): void;
}

export type LostHandler = (
  userIds: string[],
  leftAt: Date | null,
  connectedAt: ReadonlyMap<string, Date>,
  seats: ReadonlyMap<string, string>
) => void;

/** A second invite push for the same friend and room waits this long. */
export const INVITE_PUSH_GAP_MS = 60_000;
/** The most pushes one account is sent in this long, whoever invites it and to however many rooms; the invites themselves stand. */
export const INVITE_PUSHES_MAX = 5;
const INVITE_PUSH_WINDOW_MS = 10 * 60_000;
/** A hidden mark outlives any connection; the next one clears it. */
const HIDDEN_TTL_MS = 24 * 60 * 60 * 1000;

const SEPARATOR = "|";

interface Entry {
  instance: string;
  socket: string;
  /** Redis's clock at the connect, in microseconds. */
  at: bigint;
}

function parse(value: string | null | undefined): Entry | null {
  const [instance, socket, at] = value?.split(SEPARATOR) ?? [];
  if (!instance || !socket || !at || !/^\d+$/.test(at)) return null;
  return { instance, socket, at: BigInt(at) };
}

const format = (instance: string, socket: string, at: bigint) => [instance, socket, at].join(SEPARATOR);

export function openPresenceStore({
  id = instanceId,
  url,
  ns = currentKeyspace(),
  heartbeat = true,
  hooks = {},
}: {
  id?: string;
  url?: string;
  ns?: string;
  heartbeat?: boolean;
  /** Where a test makes a race happen: between a guarded read and its EXEC, before a refill's guarded write, and before a connect's first write. */
  hooks?: {
    beforeExec?: (keys: string[]) => Promise<void>;
    beforeRefill?: (userId: string) => Promise<void>;
    beforeConnect?: (userId: string) => Promise<void>;
  };
} = {}): PresenceStore {
  const key = {
    presence: (userId: string) => `${ns}:online:${userId}`,
    hidden: (userId: string) => `${ns}:hidden:${userId}`,
    invitePushed: (userId: string, roomId: string) => `${ns}:invite-pushed:${userId}:${roomId}`,
    invitePushes: (userId: string) => `${ns}:invite-pushes:${userId}`,
    heldBack: (userId: string) => `${ns}:held-back:${userId}`,
    table: (socketId: string) => `${ns}:table:${socketId}`,
    instance: (of: string) => `${ns}:instance:${of}`,
    instances: `${ns}:instances`,
    leaving: (of: string) => `${ns}:instance-leaving:${of}`,
    left: (of: string) => `${ns}:instance-left:${of}`,
    /** Set by a left instance for each socket whose departure it handed to the sweep. */
    handed: (socketId: string) => `${ns}:handed:${socketId}`,
    /** Each account with an entry naming this instance, mapped to its socket here and that connect's stamp: what a sweep reads, after the entry moved too. */
    users: (of: string) => `${ns}:instance-sockets:${of}`,
    /** An earlier version's list, a set this one never reads: it goes with its instance. */
    oldUsers: (of: string) => `${ns}:instance-users:${of}`,
    social: (userId: string) => `${ns}:social:${userId}`,
    // A counter Redis lost restarts at 1, so a value is read against the store's lifetime too.
    socialEpoch: `${ns}:social-epoch`,
  };
  const client = openRedis("presence", { url, offlineQueue: false });
  // WATCH holds for its connection, so guarded transactions run on their own, one at a time.
  const guarded = openRedis("presence", { url, offlineQueue: false });
  let guardTail: Promise<unknown> = Promise.resolve();

  /** This instance's sockets, each with the stamp Redis gave its connect once it has. */
  const mine = new Map<string, { socketId: string; at?: bigint; written: Promise<void> }>();
  const seats = new Map<string, string>();
  /** Clears that could not reach Redis, retried on every beat. */
  const unforgotten = new Map<string, string>();
  /** Marks that could not reach Redis, retried on every beat. */
  const unbumped = new Set<string>();
  /** The newest stamp Redis has given this instance; 0 before the first. */
  let newestStamp = 0n;
  let lost: LostHandler = () => {};
  let restored: (userIds: string[]) => void = () => {};
  let gone: (instance: string) => void = () => {};
  let alive = true;
  let sweepsPeers = true;
  /** Set once `leave()`'s mark has landed: from then on no peer reads this instance as alive. */
  let marked = false;
  /** The peers a lookup last found alive, asked again in each lookup's first read; never an answer in itself. */
  const knownPeers = new Set<string>();
  /** Accounts `forget` left to the sweep, by the socket their entry names. */
  const departed = new Map<string, string>();
  let leftAt: number | null = null;
  /** The beat's write of this instance's liveness while it is in flight. */
  let livenessWrite: Promise<void> | null = null;
  const warn = (msg: string) => (err: unknown) => logger.warn({ err }, msg);

  /**
   * Reads `keys` under WATCH and runs what `plan` makes of their values as one transaction;
   * resolves with what `plan` returned, or what `settle` makes of the transaction's replies, or null
   * when it planned nothing. Another writer moving a key, or the link reconnecting between WATCH
   * and EXEC, reads the keys again.
   */
  function guard<T>(
    keys: string[],
    plan: (values: (string | null)[], tx: ReturnType<RedisClient["multi"]>) => T | null,
    settle: (replies: unknown[], planned: T) => T = (_, planned) => planned
  ): Promise<T | null> {
    const run = guardTail.then(async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          await guarded.watch(keys);
          const values = await guarded.mGet(keys);
          const tx = guarded.multi();
          const planned = plan(values, tx);
          if (planned === null) {
            await guarded.unwatch();
            return null;
          }
          await hooks.beforeExec?.(keys);
          return settle(await tx.exec(), planned);
        } catch (err) {
          // node-redis keeps a WATCH's epoch across a reconnect until an UNWATCH clears it.
          await guarded.unwatch().catch(() => {});
          if (!(err instanceof WatchError) || attempt >= GUARD_ATTEMPTS) throw err;
        }
      }
    });
    guardTail = run.catch(() => {});
    return run;
  }

  /** This instance's sockets whose connect has reached Redis: the only ones a sweep can have taken or a peer can be handed. */
  function landed(): [string, { socketId: string; at?: bigint }][] {
    return [...mine].filter(([, held]) => held.at !== undefined);
  }

  async function stampNow(): Promise<bigint> {
    const [seconds = "0", micros = "0"] = await client.time();
    const at = BigInt(seconds) * 1_000_000n + BigInt(micros);
    if (at > newestStamp) newestStamp = at;
    return at;
  }

  function list(sockets: [userId: string, socketId: string, at: bigint][]): Promise<unknown> {
    // Listed before the entry is written, and unlisted only after it is cleared, so the list
    // covers every entry naming this instance whatever fails in between.
    return client.hSet(key.users(id), Object.fromEntries(sockets.map(([userId, socketId, at]) => [userId, [socketId, at].join(SEPARATOR)])));
  }

  /** The connect's write: unconditional, the newest connection taking the entry, stamped by Redis's clock. */
  async function connect(userId: string, held: { socketId: string; at?: bigint }): Promise<void> {
    await hooks.beforeConnect?.(userId);
    const at = await stampNow();
    await list([[userId, held.socketId, at]]);
    await client.set(key.presence(userId), format(id, held.socketId, at));
    held.at = at;
  }

  /**
   * Puts back each entry this instance still holds unless Redis holds a newer one, a HEAL_CHUNK to
   * a transaction; a chunk that fails is left to the next beat. A connect that never reached Redis
   * follows the newest stamp this instance has been given; with none, it is stamped now. Stamps
   * survive Redis losing its data, not a failover to a replica whose clock is behind.
   */
  async function refill(entries: readonly (readonly [string, { socketId: string; at?: bigint }])[]): Promise<void> {
    for (const chunk of healChunks(entries)) {
      const held = chunk.filter(([userId, h]) => mine.get(userId) === h);
      if (held.length === 0) continue;
      try {
        const ours: bigint[] = [];
        for (const [, h] of held) ours.push(h.at ?? (newestStamp > 0n ? newestStamp : await stampNow()));
        await list(held.map(([userId, h], i) => [userId, h.socketId, ours[i]!]));
        for (const [userId] of held) await hooks.beforeRefill?.(userId);
        await guard(
          held.map(([userId]) => key.presence(userId)),
          (values, tx) => {
            let planned = false;
            held.forEach(([userId, h], i) => {
              // Again here: the socket may have gone during the awaits above, and a clear is queued behind this.
              if (mine.get(userId) !== h) return;
              const entry = parse(values[i]);
              if (entry && entry.at >= ours[i]!) return;
              tx.set(key.presence(userId), format(id, h.socketId, ours[i]!));
              planned = true;
            });
            return planned ? true : null;
          }
        );
      } catch (err) {
        logger.warn({ err, users: held.length }, "Could not put back where accounts are connected");
      }
    }
  }

  function writeSeat(socketId: string, roomId: string): void {
    void track(client.set(key.table(socketId), roomId).catch(warn("Could not record the table a socket sits at")));
  }

  /** True when this call removed the entry naming this instance's `socketId`. */
  async function clear(userId: string, socketId: string): Promise<boolean> {
    const cleared = await guard([key.presence(userId)], ([current], tx) => {
      const entry = parse(current);
      if (entry?.instance !== id || entry.socket !== socketId) return null;
      tx.del(key.presence(userId));
      return true;
    });
    // Unlisted only when no entry names this instance for it: cleared, or moved elsewhere.
    if (!mine.has(userId)) await client.hDel(key.users(id), userId);
    return cleared === true;
  }

  function forget(userId: string, socketId: string): boolean {
    const held = mine.get(userId);
    const written = held?.socketId === socketId ? held.written : Promise.resolve();
    if (held?.socketId === socketId) mine.delete(userId);
    // Only an entry whose connect has landed can be left to a sweep; one still being written is cleared here.
    if (marked && held?.socketId === socketId && held.at !== undefined) {
      departed.set(userId, socketId);
      void track(hand(socketId).catch(warn("Could not mark a departure as the sweep's")));
      void track(reportIfGone(userId, socketId));
      return true;
    }
    // After its own connect's write, or a late write would put back what this clears.
    void track(
      written
        .then(() => clear(userId, socketId))
        .then(
          () => settled(userId, socketId),
          (err: unknown) => {
            if (!mine.has(userId)) unforgotten.set(userId, socketId);
            logger.warn({ err, userId }, "Could not clear where an account was connected");
          }
        )
    );
    return false;
  }

  function hand(socketId: string): Promise<unknown> {
    return client.set(key.handed(socketId), "1", { expiration: { type: "PX", value: LEFT_KEPT_MS } });
  }

  /** A sweep reports only an entry it finds: one a peer took during a lapse, never put back, is reported here. */
  async function reportIfGone(userId: string, socketId: string): Promise<void> {
    let value: string | null = null;
    for (let attempt = 1; ; attempt++) {
      try {
        value = await client.get(key.presence(userId));
        break;
      } catch (err) {
        // Unread, the entry may be gone and no sweep would report it: a possible flicker beats online for good.
        if (attempt >= 2) {
          logger.warn({ err, userId }, "Could not read whether a sweep will report a departure; reported here");
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, REPORT_RETRY_MS));
      }
    }
    if (value !== null || departed.get(userId) !== socketId) return;
    departed.delete(userId);
    lost([userId], new Date(leftAt ?? now()), new Map(), new Map());
  }

  /** Only the clear still owed for this socket: a later socket's clear that failed meanwhile stays owed. */
  function settled(userId: string, socketId: string): void {
    if (unforgotten.get(userId) === socketId) unforgotten.delete(userId);
  }

  /** Clears that failed before; one for an account connected here again is dropped. */
  async function retryClears(): Promise<void> {
    for (const [userId, socketId] of [...unforgotten]) {
      if (mine.has(userId)) unforgotten.delete(userId);
      else if ((await clear(userId, socketId).catch(() => null)) !== null) settled(userId, socketId);
    }
  }

  async function liveAmong(ids: readonly string[]): Promise<Set<string>> {
    const others = ids.filter((i) => i !== id);
    const live = new Set(ids.includes(id) && alive ? [id] : []);
    if (others.length === 0) return live;
    const found = await client.mGet(others.map(key.instance));
    others.forEach((other, i) => {
      if (found[i] !== null) live.add(other);
    });
    return live;
  }

  /** Of `ids`, which `live` does not hold, those inside their leaving window: never swept, never a peer. */
  async function leavingAmong(ids: readonly string[], live: Set<string>): Promise<Set<string>> {
    const gone = ids.filter((i) => !live.has(i) && i !== id);
    const leaving = new Set(ids.includes(id) && !alive ? [id] : []);
    if (gone.length === 0) return leaving;
    const found = await client.mGet(gone.map(key.leaving));
    gone.forEach((other, i) => {
      if (found[i] !== null) leaving.add(other);
    });
    return leaving;
  }

  async function liveInstances(): Promise<string[]> {
    const members = await client.sMembers(key.instances);
    return [...(await liveAmong(members))].filter((m) => m !== id);
  }

  /**
   * The one reader of where accounts are, for both answers: `live` is what seats and peers read,
   * `shown` what friends are shown. Inside its leaving window an instance's accounts are gone to
   * the first and still there to the second, until the sweep that tells their friends.
   */
  async function seen(userIds: readonly string[], { shown = true } = {}): Promise<{ userId: string; entry: Entry; live: boolean; shown: boolean }[]> {
    if (userIds.length === 0) return [];
    const known = [...knownPeers];
    const first = await client.mGet([...userIds.map(key.presence), ...known.map(key.instance)]);
    const entries = first.slice(0, userIds.length).map(parse);
    const alivePeer = new Set(known.filter((_, i) => first[userIds.length + i] !== null));
    for (const peer of known) if (!alivePeer.has(peer)) knownPeers.delete(peer);
    const elsewhere = entries.flatMap((e) => (e && e.instance !== id ? [e] : []));
    const others = [...new Set(elsewhere.map((e) => e.instance))].filter((peer) => !known.includes(peer));
    const handable = shown ? elsewhere.filter((e) => !alivePeer.has(e.instance)).map((e) => e.socket) : [];
    const second = [...others.map(key.instance), ...handable.map(key.handed)];
    const found = second.length > 0 ? await client.mGet(second) : [];
    others.forEach((peer, i) => {
      if (found[i] === null) return;
      alivePeer.add(peer);
      knownPeers.add(peer);
    });
    const handed = new Set(handable.filter((_, i) => found[others.length + i] !== null));
    return userIds.flatMap((userId, i) => {
      const entry = entries[i];
      if (!entry) return [];
      if (entry.instance !== id) {
        const live = alivePeer.has(entry.instance);
        return [{ userId, entry, live, shown: live || handed.has(entry.socket) }];
      }
      // This instance's own sockets are known here first-hand, an entry whose clear has not landed yet included.
      const held = mine.get(userId)?.socketId === entry.socket;
      return [{ userId, entry, live: alive && held, shown: held || departed.get(userId) === entry.socket }];
    });
  }

  async function shownOnline(userIds: readonly string[]): Promise<Set<string>> {
    return new Set((await seen(userIds)).filter((s) => s.shown).map((s) => s.userId));
  }

  async function locate(userIds: readonly string[], { tables = false } = {}): Promise<Map<string, Located>> {
    const where = new Map<string, Located>();
    for (const s of await seen(userIds, { shown: false })) if (s.live) where.set(s.userId, { instance: s.entry.instance, socket: s.entry.socket });
    if (tables && where.size > 0) {
      const located = [...where.values()];
      const rooms = await client.mGet(located.map((l) => key.table(l.socket)));
      located.forEach((l, i) => (l.table = rooms[i] ?? null));
    }
    return where;
  }

  /**
   * Clears a dead instance's entries, a batch to a transaction; the delete that succeeds is what
   * makes this instance the one to report it. Its listing and its place in `instances` go only
   * while it still has no liveness: one that came back keeps both. Its inbox is left to its own
   * expiry, so one that came back loses nothing queued for it.
   */
  async function sweep(dead: string): Promise<void> {
    const listed = Object.entries(await client.hGetAll(key.users(dead))).map(([userId, value]) => {
      const [socket = "", at = ""] = value.split(SEPARATOR);
      return [userId, socket, /^\d+$/.test(at) ? new Date(Number(BigInt(at) / 1000n)) : undefined] as const;
    });
    for (let i = 0; i < listed.length; i += SWEEP_BATCH) {
      if (!sweepsPeers) return;
      const batch = listed.slice(i, i + SWEEP_BATCH);
      const took = await guard(
        [key.instance(dead), key.left(dead), ...batch.map(([userId]) => key.presence(userId))],
        ([liveness, left, ...values], tx) => {
          if (liveness !== null) return null;
          const ids: string[] = [];
          const connectedAt = new Map<string, Date>();
          /** Which of the transaction's replies is each socket's seat. */
          const seatReplies: [userId: string, reply: number][] = [];
          let replies = 0;
          values.forEach((value, j) => {
            const [userId, socket, listedAt] = batch[j]!;
            const entry = parse(value);
            if (entry?.instance === dead) {
              tx.del([key.presence(userId), key.handed(entry.socket)]).getDel(key.table(entry.socket));
              seatReplies.push([userId, replies + 1]);
              replies += 2;
              ids.push(userId);
              connectedAt.set(userId, new Date(Number(entry.at / 1000n)));
            } else {
              // Reconnected elsewhere, or gone, before this sweep: its socket here may still hold a seat no disconnect dropped.
              tx.getDel(key.table(socket));
              if (listedAt) connectedAt.set(userId, listedAt);
              seatReplies.push([userId, replies]);
              replies += 1;
            }
          });
          const leftAt = left && /^\d+$/.test(left) ? new Date(Number(left)) : null;
          return seatReplies.length > 0 ? { ids, connectedAt, leftAt, seatReplies, seats: new Map<string, string>() } : null;
        },
        // Read from the transaction that took them, so only one sweep drops a seat: a GETDEL's room is its claim.
        // A left instance's own disconnects dropped its seats; a key left is an unseat that did not land.
        (replies, took) => {
          if (took.leftAt !== null) return took;
          for (const [userId, reply] of took.seatReplies) {
            const room = replies[reply];
            if (typeof room === "string") took.seats.set(userId, room);
          }
          return took;
        }
      );
      // Told per batch: a later batch failing must not cost these their friends' notice.
      if (took && (took.ids.length > 0 || took.seats.size > 0)) lost(took.ids, took.leftAt, took.connectedAt, took.seats);
    }
    const removed = await guard(
      [key.instance(dead)],
      ([liveness], tx) => {
        if (liveness !== null) return null;
        tx.sRem(key.instances, dead).del([key.users(dead), key.oldUsers(dead), key.left(dead)]);
        return true;
      },
      // Every peer that saw it lapse can run this transaction; the one whose SREM removed it reports it.
      ([took]) => Number(took) === 1
    );
    if (!removed) return;
    // The SREM is the cluster's one report: an instance stopping meanwhile cannot wake what it owned, so it hands the report back.
    if (!sweepsPeers) await client.sAdd(key.instances, dead);
    else gone(dead);
  }

  function markEpoch(): Promise<unknown> {
    return client.set(key.socialEpoch, randomUUID(), { condition: "NX" });
  }

  async function bump(userIds: Iterable<string>): Promise<void> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return;
    const batch = client.multi();
    for (const userId of ids) batch.incr(key.social(userId)).pExpire(key.social(userId), SOCIAL_TTL_MS);
    try {
      await batch.execAsPipeline();
      for (const userId of ids) unbumped.delete(userId);
    } catch (err) {
      for (const userId of ids) unbumped.add(userId);
      throw err;
    }
  }

  async function beat(): Promise<void> {
    if (!alive) return;
    await markEpoch();
    // Again after the await: a `leave()` meanwhile deleted the liveness, and this would put it back.
    if (!alive) return;
    const written = client
      .multi()
      .set(key.instance(id), "1", { expiration: { type: "PX", value: INSTANCE_TTL_MS }, GET: true })
      .sAdd(key.instances, id)
      .exists(key.users(id))
      .execAsPipeline();
    const settled = written.then(() => {}, () => {});
    livenessWrite = settled;
    const [was, , listed] = await written.finally(() => {
      if (livenessWrite === settled) livenessWrite = null;
    });
    // Read as the reply arrives, before any other await: a connect whose list write was queued behind
    // the pipeline has not landed, and one whose entry was written ahead of it has.
    const sweepable = landed();
    // Lapsed (a stall, a partition, a Redis restart) or swept by a peer that saw it lapse: a sweep
    // can land after the restore, and then its deleted list is what the next beat sees.
    // So a connect refused meanwhile refills with a stamp no older than this beat.
    await stampNow();
    if (was === null || (Number(listed) === 0 && sweepable.length > 0)) {
      await restore();
      // A peer that swept this instance told its friends these accounts went offline.
      const back = sweepable.filter(([userId, held]) => mine.get(userId) === held).map(([userId]) => userId);
      if (back.length > 0) restored(back);
    } else {
      await heal();
    }
    await retryClears();
    if (unbumped.size > 0) await bump(unbumped).catch(warn("Could not mark friend lists as changed"));
    if (!sweepsPeers) return;
    const members = await client.sMembers(key.instances);
    const live = await liveAmong(members);
    const leaving = await leavingAmong(members, live);
    for (const member of members) {
      if (!sweepsPeers) return;
      if (live.has(member) || leaving.has(member)) continue;
      // One member's keys failing, a wrong type left by another version among them, must not stop the sweep of those after it.
      await sweep(member).catch((err: unknown) => {
        presenceSweepsFailed.inc();
        logger.warn({ err, member }, "Could not sweep a dead instance");
      });
    }
  }

  /** Fills any of this instance's entries Redis no longer holds, and only those. */
  async function heal(): Promise<void> {
    for (const chunk of healChunks([...mine])) {
      if (chunk.length === 0) continue;
      const values = await client.mGet(chunk.map(([userId]) => key.presence(userId)));
      await refill(chunk.filter((_, i) => values[i] === null));
    }
  }

  async function restore(): Promise<void> {
    await refill([...mine]);
    for (const [socketId, roomId] of seats) writeSeat(socketId, roomId);
  }

  client.on("ready", () => {
    void track(markEpoch().catch(warn("Could not mark the store's lifetime")));
    void track(restore());
    if (heartbeat) void track(beat().catch(warn("Presence heartbeat failed")));
  });
  // Clears run on this link, which reconnects on its own clock: after `leave()` no beat retries them.
  guarded.on("ready", () => void track(retryClears().catch(warn("Could not retry clears"))));

  let beating: Promise<void> | null = null;
  const timer = heartbeat
    ? setInterval(() => {
        if (!client.isOpen) return clearInterval(timer);
        if (beating) return;
        beating = beat()
          .catch(warn("Presence heartbeat failed"))
          .finally(() => (beating = null));
      }, HEARTBEAT_MS)
    : undefined;
  (timer as unknown as { unref?: () => void } | undefined)?.unref?.();

  return {
    id,
    record(userId, socketId) {
      const held: { socketId: string; at?: bigint; written: Promise<void> } = { socketId, written: Promise.resolve() };
      held.written = track(connect(userId, held).catch(warn("Could not record where an account is connected")));
      mine.set(userId, held);
      unforgotten.delete(userId);
      departed.delete(userId);
      // Issued before the socket's own reports, on the same connection, so theirs land after it.
      void track(client.del(key.hidden(userId)).catch(warn("Could not clear an account's hidden mark")));
    },
    forget,
    setHidden(userId, hidden) {
      const written = hidden
        ? client.set(key.hidden(userId), "1", { expiration: { type: "PX", value: HIDDEN_TTL_MS } })
        : client.del(key.hidden(userId));
      void track(written.catch(warn("Could not record whether an account's app is in sight")));
    },
    async isHidden(userId) {
      return client.exists(key.hidden(userId)).then((n) => Number(n) === 1, () => false);
    },
    async claimInvitePush(userId, roomId) {
      try {
        const first = await client.set(key.invitePushed(userId, roomId), "1", { condition: "NX", expiration: { type: "PX", value: INVITE_PUSH_GAP_MS } });
        if (first === null) return false;
        const pushes = key.invitePushes(userId);
        const [sent] = await client.multi().incr(pushes).pExpire(pushes, INVITE_PUSH_WINDOW_MS, "NX").exec();
        return Number(sent) <= INVITE_PUSHES_MAX;
      } catch {
        return true;
      }
    },
    async holdBack(userId, ms) {
      await client
        .set(key.heldBack(userId), "1", { expiration: { type: "PX", value: ms } })
        .catch(warn("Could not record that an account left a match"));
    },
    async heldBackMs(userId) {
      return client.pTTL(key.heldBack(userId)).then((ms) => Math.max(0, Number(ms)), () => 0);
    },
    seat(socketId, roomId) {
      seats.set(socketId, roomId);
      writeSeat(socketId, roomId);
    },
    unseat(socketId) {
      if (!seats.delete(socketId)) return;
      void track(client.del(key.table(socketId)).catch(warn("Could not clear the table a socket sat at")));
    },
    locate,
    shownOnline,
    bumpSocial(userIds) {
      void track(bump(userIds).catch(warn("Could not mark friend lists as changed")));
    },
    async social(userId) {
      const [epoch, count] = await client.mGet([key.socialEpoch, key.social(userId)]);
      return epoch ? `${epoch}.${count ?? 0}` : null;
    },
    async socialAgeMs(userId) {
      const left = await client.pTTL(key.social(userId));
      return left > 0 ? SOCIAL_TTL_MS - left : null;
    },
    async livePeers() {
      return (await liveInstances()).length;
    },
    liveInstances,
    beat,
    onLost(handler) {
      lost = handler;
    },
    onRestored(handler) {
      restored = handler;
    },
    onGone(handler) {
      gone = handler;
    },
    quiesce() {
      sweepsPeers = false;
    },
    leave() {
      if (!alive) return Promise.resolve();
      alive = false;
      clearInterval(timer);
      const at = now();
      leftAt = at;
      const mark = (async () => {
        await livenessWrite;
        // One transaction: a sweep that sees the liveness gone sees the leaving mark too.
        await client
          .multi()
          .del(key.instance(id))
          .set(key.leaving(id), "1", { expiration: { type: "PX", value: LEAVING_MS } })
          .set(key.left(id), String(at), { expiration: { type: "PX", value: LEFT_KEPT_MS } })
          .exec();
        marked = true;
        // After the mark, not in it: the mark's size is a shutdown budget step; a socket gone meanwhile is handed by `forget`.
        const sockets = landed().map(([, held]) => held.socketId);
        if (sockets.length === 0) return;
        const handing = client.multi();
        for (const socketId of sockets) handing.set(key.handed(socketId), "1", { expiration: { type: "PX", value: LEFT_KEPT_MS } });
        void track(handing.execAsPipeline().catch(warn("Could not hand this instance's sockets to the sweep")));
      })().catch(warn("Could not mark this instance as leaving"));
      // No beat retries these after `leave()`; the leaving window gives them until the sweep.
      void track(retryClears().catch(warn("Could not retry clears on leaving")));
      return track(mark);
    },
    close() {
      clearInterval(timer);
      client.destroy();
      guarded.destroy();
    },
  };
}

let store: PresenceStore | null = null;
let lostHandler: LostHandler = () => {};
let restoredHandler: (userIds: string[]) => void = () => {};
let goneHandler: (instance: string) => void = () => {};

/** Opened at boot; until then, and after `closePresence`, nothing is recorded and nobody is found. */
export function openPresence(url?: string): PresenceStore {
  if (store) return store;
  store = openPresenceStore({ url });
  store.onLost(lostHandler);
  store.onRestored(restoredHandler);
  store.onGone(goneHandler);
  return store;
}

export function closePresence(): void {
  store?.close();
  store = null;
}

export function quiescePresence(): void {
  store?.quiesce();
}

export function leavePresence(): Promise<void> {
  return store?.leave() ?? Promise.resolve();
}

export function onPresenceLost(handler: LostHandler): void {
  lostHandler = handler;
  store?.onLost(handler);
}

export function onPresenceRestored(handler: (userIds: string[]) => void): void {
  restoredHandler = handler;
  store?.onRestored(handler);
}

export function onInstanceGone(handler: (instance: string) => void): void {
  goneHandler = handler;
  store?.onGone(handler);
}

export function recordPresence(userId: string, socketId: string): void {
  store?.record(userId, socketId);
}

/** True when the departure is a peer's sweep to report (see `PresenceStore.forget`). */
export function forgetPresence(userId: string, socketId: string): boolean {
  return store?.forget(userId, socketId) ?? false;
}

export function seatPresence(socketId: string, roomId: string): void {
  store?.seat(socketId, roomId);
}

export function unseatPresence(socketId: string): void {
  store?.unseat(socketId);
}

export function presenceKey(userId: string): string {
  return `${currentKeyspace()}:online:${userId}`;
}

function opened(): PresenceStore {
  if (!store) throw new Error("presence is not open");
  return store;
}

export function locate(userIds: readonly string[], opts?: { tables?: boolean }): Promise<Map<string, Located>> {
  return opened().locate(userIds, opts);
}

export function shownOnline(userIds: readonly string[]): Promise<Set<string>> {
  return opened().shownOnline(userIds);
}

/** The instance each account is connected to; an account with no live entry is absent. */
export async function instancesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  return new Map([...(await locate(userIds))].map(([userId, l]) => [userId, l.instance]));
}

export function livePeers(): Promise<number> {
  return opened().livePeers();
}

export function liveInstances(): Promise<string[]> {
  return opened().liveInstances();
}

export function setHidden(userId: string, hidden: boolean): void {
  store?.setHidden(userId, hidden);
}

export function isHidden(userId: string): Promise<boolean> {
  return store?.isHidden(userId) ?? Promise.resolve(false);
}

export function claimInvitePush(userId: string, roomId: string): Promise<boolean> {
  return store?.claimInvitePush(userId, roomId) ?? Promise.resolve(true);
}

export function holdBack(userId: string, ms: number): Promise<void> {
  return store?.holdBack(userId, ms) ?? Promise.resolve();
}

export function heldBackMs(userId: string): Promise<number> {
  return store?.heldBackMs(userId) ?? Promise.resolve(0);
}

export function bumpSocial(userIds: readonly string[]): void {
  store?.bumpSocial(userIds);
}

export function socialVersion(userId: string): Promise<string | null> {
  return opened().social(userId);
}

export function socialAgeMs(userId: string): Promise<number | null> {
  return opened().socialAgeMs(userId);
}
