import AsyncStorage from "@react-native-async-storage/async-storage";
import { ACTIVE_ROOM_KEY, WAITING_ROOM_KEY, WATCHED_ROOM_KEY } from "@/lib/storageKeys";
import type { HeldSeat, WireRoomState } from "@/shared/protocol";

/**
 * What brings a player back to a table once the provider holding it is gone — a
 * cold start, or leaving the `(online)` group, which unmounts it. Three handles,
 * because they answer different questions: `roomId` asks `game:rejoin` for a live
 * game, `waitingCode` asks `room:rejoin` for a seat in a lobby. A waiting room has
 * no `active_games` row, so its id as `roomId` is a question the server can only
 * answer with a terminal rejoin failure. `watchedCode` asks `room:spectate`, and only with no seat to
 * go back to: a watcher has none.
 */
export interface TableHandles {
  roomId: string | null;
  waitingCode: string | null;
  watchedCode: string | null;
}

/**
 * What a room's status says of the handles. `finished` leaves `roomId` alone: the rooms row reads it
 * between the rounds of a running match too, and what ends the match is `game:round_over`.
 */
export function handlesFor(room: Pick<WireRoomState, "roomId" | "code" | "status">): Partial<TableHandles> {
  if (room.status === "finished") return { waitingCode: null };
  return room.status === "in_progress"
    ? { roomId: room.roomId, waitingCode: null }
    : { roomId: null, waitingCode: room.code };
}

export async function readTableHandles(): Promise<TableHandles> {
  const [roomId, waitingCode, watchedCode] = await Promise.all([
    AsyncStorage.getItem(ACTIVE_ROOM_KEY),
    AsyncStorage.getItem(WAITING_ROOM_KEY),
    AsyncStorage.getItem(WATCHED_ROOM_KEY),
  ]);
  return { roomId, waitingCode, watchedCode };
}

/** Writes only the handles named; a null removes one. */
export async function storeTableHandles(next: Partial<TableHandles>): Promise<void> {
  const write = (key: string, value: string | null | undefined) => {
    if (value === undefined) return;
    return (value ? AsyncStorage.setItem(key, value) : AsyncStorage.removeItem(key)).catch(() => {});
  };
  await Promise.all([
    write(ACTIVE_ROOM_KEY, next.roomId),
    write(WAITING_ROOM_KEY, next.waitingCode),
    write(WATCHED_ROOM_KEY, next.watchedCode),
  ]);
}

const seatListeners = new Set<() => void>();

/** Hears each seat the server says the account holds, once this device has kept its handle. Returns the unsubscribe. */
export function onSeatHeld(listener: () => void): () => void {
  seatListeners.add(listener);
  return () => void seatListeners.delete(listener);
}

/** A seat taken on any device: this one can go back to it as well. */
export async function keepHeldSeat({ roomId, code, live }: HeldSeat): Promise<void> {
  await storeTableHandles(live ? { roomId, waitingCode: null } : { roomId: null, waitingCode: code });
  seatListeners.forEach((tell) => tell());
}

/** Every handle removed, resolved once storage has them gone. */
export async function forgetTableHandles(): Promise<void> {
  await AsyncStorage.multiRemove([ACTIVE_ROOM_KEY, WAITING_ROOM_KEY, WATCHED_ROOM_KEY]).catch(() => {});
}

/** Whether a live game is waiting for this player — what home offers to resume. */
export async function holdsLiveTable(): Promise<boolean> {
  return !!(await AsyncStorage.getItem(ACTIVE_ROOM_KEY));
}
