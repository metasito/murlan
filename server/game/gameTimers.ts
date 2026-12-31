import type { OnlineGameState } from "./gameRoom.ts";
import { testOnlyEnv } from "../http/testOnlyEnv.ts";
import { TURN_TIMEOUT_MS } from "../../lib/game/gameEngine.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";
import { DISCONNECT_GRACE_MS } from "../../shared/rejoin.ts";
import { BOT_THINK_MS } from "../../lib/game/turnSchedule.ts";
import { clock, now } from "../http/clock.ts";
import type { TurnClock, VoteState } from "../../shared/protocol.ts";

/**
 * Keys: `afk`, `disconnect` and `lobbyGrace` are `roomId:userId` (`seatKey`); `bot`,
 * `autoStart` and `voteDeadline` are the room id.
 */
export const TIMER_KINDS = ["afk", "disconnect", "lobbyGrace", "bot", "autoStart", "voteDeadline"] as const;
export type TimerKind = (typeof TIMER_KINDS)[number];

/**
 * A seat waiting to be given back must not be what keeps the process alive:
 * shutdown disconnects every socket, which arms a lobby grace per lobby, and
 * the row outlives the process either way. A vote deadline is armed at every
 * round's end and a restore re-arms it, so nothing is lost by not waiting.
 */
const UNREF: ReadonlySet<TimerKind> = new Set(["lobbyGrace", "voteDeadline"]);

interface Armed {
  handle: unknown;
  deadline: number;
}

/** By room, then key: every move clears its room's, so that must not cost a look at every other table's. */
const timers = new Map<TimerKind, Map<string, Map<string, Armed>>>(TIMER_KINDS.map((kind) => [kind, new Map()]));

const roomOf = (key: string) => key.split(":", 1)[0]!;
const armedAt = (kind: TimerKind, key: string) => timers.get(kind)!.get(roomOf(key))?.get(key);

function forget(kind: TimerKind, key: string): void {
  const rooms = timers.get(kind)!;
  const entries = rooms.get(roomOf(key));
  entries?.delete(key);
  if (entries?.size === 0) rooms.delete(roomOf(key));
}

let stopped = false;

/** Every later `arm` arms nothing: a shutdown has cleared the tables' timers for good. */
export function stopArming(): void {
  stopped = true;
}

/** Replaces whatever this key had armed. The entry is gone before `onExpire` runs. Returns the entry, none once stopped. */
export function arm(kind: TimerKind, key: string, ms: number, onExpire: () => void): object | undefined {
  clear(kind, key);
  if (stopped) return undefined;
  const handle = clock().setTimeout(() => {
    forget(kind, key);
    onExpire();
  }, ms);
  if (UNREF.has(kind)) (handle as { unref?: () => void }).unref?.();
  const armed = { handle, deadline: now() + ms };
  const rooms = timers.get(kind)!;
  const entries = rooms.get(roomOf(key)) ?? new Map<string, Armed>();
  rooms.set(roomOf(key), entries.set(key, armed));
  return armed;
}

/** Whether `entry`, as `arm` returned it, is still what this key has armed: neither cleared nor replaced. */
export function stillArmed(kind: TimerKind, key: string, entry: object | undefined): boolean {
  return entry !== undefined && armedAt(kind, key) === entry;
}

/** Returns whether one was armed. */
export function clear(kind: TimerKind, key: string): boolean {
  const armed = armedAt(kind, key);
  if (!armed) return false;
  clock().clearTimeout(armed.handle);
  forget(kind, key);
  return true;
}

export function pending(kind: TimerKind, key: string): boolean {
  return armedAt(kind, key) !== undefined;
}

/** When it fires, on `now()`'s clock; undefined when nothing is armed. */
export function deadline(kind: TimerKind, key: string): number | undefined {
  return armedAt(kind, key)?.deadline;
}

export function pendingKeys(kind: TimerKind): string[] {
  return [...timers.get(kind)!.values()].flatMap((entries) => [...entries.keys()]);
}

function roomKeys(kind: TimerKind, roomId: string): string[] {
  return [...(timers.get(kind)!.get(roomId)?.keys() ?? [])];
}

/**
 * Read per call, never frozen at module scope.
 *
 * A module-scope read is settled by whoever imports this first, and ESM hoists
 * every import above the module body — so a test setting one of these in its own
 * body only reaches the modules that were *not* already in the static graph.
 * Which ones those are is an accident of who imports whom, and it changes
 * silently when anyone adds an import anywhere in `server/`.
 * Pinned by `tests/tooling/timerEnvIsLive.test.ts`.
 *
 * An override over `ceilingMs` throws: a test asking for more than the ceiling
 * would be testing a clock no seat gets.
 */
function timeoutFromEnv(name: string, defaultMs: number, ceilingMs = Infinity): number {
  const raw = testOnlyEnv(name);
  if (!raw) return defaultMs;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultMs;
  if (parsed > ceilingMs) throw new Error(`${name}=${raw} is over its ${ceilingMs} ms ceiling`);
  return parsed;
}

export const afkTimeoutMs = () => timeoutFromEnv("MURLAN_AFK_TIMEOUT_MS", TURN_TIMEOUT_MS, CLOCK_CEILING_MS);
export const disconnectGraceMs = () => timeoutFromEnv("MURLAN_DISCONNECT_GRACE_MS", DISCONNECT_GRACE_MS);
/** How long a player who left a match by choice waits for quick match (docs/product/GAME-DECISIONS.md). */
export const leaveWaitMs = () => timeoutFromEnv("MURLAN_LEAVE_WAIT_MS", 2 * 60_000);
/**
 * Shorter than the in-game grace on purpose. A player who drops mid-round is
 * one everyone is already waiting for, and a minute is worth it. A seat in a
 * lobby is one nobody has arrived for yet, so holding it that long blocks the
 * room from filling — this only has to outlast a network hiccup.
 */
export const lobbyGraceMs = () => timeoutFromEnv("MURLAN_LOBBY_GRACE_MS", 20_000);
/**
 * A room a player opened: its people know each other, and its host leaves the app to send the code.
 * A phone closes the connection while they do. A quick match keeps the short grace: strangers are waiting to fill it.
 */
export const openedRoomGraceMs = () => timeoutFromEnv("MURLAN_LOBBY_GRACE_MS", 120_000);
/**
 * How long a seat invited into a room is held before a stranger may take it.
 *
 * Not derived from any of the graces above: every one of those guards a seat
 * whose occupant was connected and dropped, and this one guards a seat for
 * someone who has never arrived. Two minutes is the decision recorded in
 * `docs/product/BRIEF.md` §3.3 — a minute is hostile to the friend still on the bus,
 * ten is hostile to the room.
 */
export const seatHoldMs = () => timeoutFromEnv("MURLAN_SEAT_HOLD_MS", 120_000);
/**
 * How long a client has to say it received a state broadcast before the server
 * sends it again. Generous: this must outlast a slow round trip on mobile, or a
 * table on a bad connection pays a duplicate snapshot for every move.
 */
export const stateAckTimeoutMs = () => timeoutFromEnv("MURLAN_STATE_ACK_TIMEOUT_MS", 5_000);
// Tunable for tests, which otherwise pay it on every move of every table a
// disconnect hands over to the bot.
export const botMoveDelayMs = (thinkMs: number = BOT_THINK_MS) => timeoutFromEnv("MURLAN_BOT_MOVE_DELAY_MS", thinkMs);
export const sweepIntervalMs = () => timeoutFromEnv("MURLAN_SWEEP_INTERVAL_MS", 5 * 60_000);
/**
 * How long a matchmade table waits, once full, before dealing itself.
 *
 * Long enough that the last arrival sees the table they joined rather than a
 * round already in flight, short enough that nobody reads it as a stall.
 */
export const autoStartDelayMs = () => timeoutFromEnv("MURLAN_AUTOSTART_DELAY_MS", 4_000);
/** How often waiting quick matches are looked over for two that could be one. */
export const quickMatchMergeMs = () => timeoutFromEnv("MURLAN_QUICK_MATCH_MERGE_MS", 3_000);
/** docs/product/GAME-RULES.md § Decisions, "The next-round vote deadline". */
export const voteDeadlineMs = () => timeoutFromEnv("MURLAN_VOTE_DEADLINE_MS", 30_000, CLOCK_CEILING_MS);

export function clearAutoStart(roomId: string) {
  clear("autoStart", roomId);
}

/** Milliseconds left on a deadline, floored at 0. Zero when nothing is armed. */
export function msUntil(deadlineMs: number | undefined): number {
  return deadlineMs === undefined ? 0 : Math.max(0, deadlineMs - now());
}

/**
 * The turn's deadline as a table is told it: time left, never the deadline itself, which rides
 * along only as a reset key, since a device clock off by minutes would draw an absolute time as a
 * clock already over.
 */
export function turnDeadlineOf(deadlineMs: number | undefined): TurnClock {
  return { turnDeadlineMs: deadlineMs, turnRemainingMs: msUntil(deadlineMs) };
}

/** The next-round vote's deadline, told as `turnDeadlineOf` tells the turn's. */
export function voteDeadlineOf(deadlineMs: number): Required<Pick<VoteState, "deadlineMs" | "remainingMs">> {
  return { deadlineMs, remainingMs: msUntil(deadlineMs) };
}

/** Keyed per room as well as per account: a grace at one table says nothing of a seat at another. */
export function seatKey(roomId: string, userId: string): string {
  return `${roomId}:${userId}`;
}

export function clearAfkTimer(roomId: string, userId: string) {
  clear("afk", seatKey(roomId, userId));
}

export function clearTurnTimers(roomId: string) {
  for (const key of roomKeys("afk", roomId)) clear("afk", key);
  clear("bot", roomId);
}

export function clearRoomTimers(roomId: string) {
  clearTurnTimers(roomId);
  clearAutoStart(roomId);
  clear("voteDeadline", roomId);
}

/** Who is holding a seat in this room without a connection to it. */
export function usersInLobbyGrace(roomId: string): string[] {
  return roomKeys("lobbyGrace", roomId).map((key) => key.slice(roomId.length + 1));
}

/**
 * Cancels every pending lobby release in a room.
 *
 * A seat can be held under one of these while its game is still live, so the
 * timer outlives a table that is disposed underneath it — and fires against a
 * room that no longer exists.
 */
export function clearRoomLobbyGraces(roomId: string) {
  for (const userId of usersInLobbyGrace(roomId)) clearLobbyGrace(roomId, userId);
}

/** Cancels a pending lobby release. Returns whether one was armed. */
export function clearLobbyGrace(roomId: string, userId: string): boolean {
  return clear("lobbyGrace", seatKey(roomId, userId));
}

/**
 * Cancels the grace a disconnected seat is held under, and says whether one was
 * armed. Deliberately not the AFK window beside it: a rejoin proves the player
 * is back, not that they have taken their turn, and re-arming the clock on
 * every rejoin lets a client loop hold a table open indefinitely.
 */
export function clearDisconnectGrace(roomId: string, userId: string): boolean {
  return clear("disconnect", seatKey(roomId, userId));
}

export function clearAllTimersForUser(userId: string, roomId: string) {
  clearDisconnectGrace(roomId, userId);
  clearAfkTimer(roomId, userId);
  clearLobbyGrace(roomId, userId);
}

/** Cancels the grace timers of everyone seated in this room. */
export function clearRoomDisconnectTimers(game: OnlineGameState) {
  for (const uid of Object.values(game.playerMap)) clearDisconnectGrace(game.roomId, uid);
}
