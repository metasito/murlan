// What the camera carries between home and the room it flies into: each is its own route, so what was
// set in the one is handed to the other through here, once.
import { bringToTable, type PortraitPlace } from "@/components/table/arrivalModel";
import type { Box } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import type { QuickModeId } from "@/components/rooms/quickModes";
import type { LocalMode, TableDraft } from "@/components/rooms/useTableSetup";

/** How a room was set when the camera left it: each way to play has its own choices. */
export type RoomDraft = { mode: LocalMode; table: TableDraft } | { mode: "online" | "friends"; quick: QuickModeId };

type DraftOf<M extends HomeMode> = Extract<RoomDraft, M extends LocalMode ? { table: TableDraft } : { quick: QuickModeId }>;

/** Home writes in it for as long as its copy of the room can be pressed: until the room's own screen lies over it. */
export interface Landing<M extends HomeMode = HomeMode> {
  draft: DraftOf<M>;
  /** Pressed on home's copy. */
  start: boolean;
  back: boolean;
}

const kept = new Map<HomeMode, RoomDraft>();

/** How a room was last set, for the next visit. */
export const keepDraft = (draft: RoomDraft): void => void kept.set(draft.mode, draft);
export const keptDraft = (mode: HomeMode): RoomDraft | undefined => kept.get(mode);

let landing: Landing | null = null;
let flown = false;
let home: ((draft: RoomDraft, ready: () => void) => void) | null = null;

/** Home hands over the room it has just flown into. */
export function land(at: Landing): void {
  landing = at;
  flown = true;
}

/** Home is what is looked at again. */
export function backHome(): void {
  flown = false;
  dived = false;
}

const NEVER = -Infinity;
let risen: HomeMode | null = null;

/** Called as a table is left for home: it opens on the way to play that table was of, and the camera comes up out of its card. */
export function riseInto(mode: HomeMode): void {
  risen = mode;
  up = NEVER;
}

/** Whether home opens under a camera that comes up, and so is not to be seen at rest before it does. */
export const rises = (): boolean => risen !== null;

/** Home's side of `riseInto`, once. */
export function takeRise(): HomeMode | null {
  const mode = risen;
  risen = null;
  return mode;
}

let dived = false;

/** Opens a table straight from home, whose camera already stands inside the card of `mode`. */
export function diveToTable(mode: HomeMode, open: () => void): void {
  dived = true;
  bringToTable({ mode, seats: [] });
  open();
}

/**
 * The side of the room of `mode`: what home handed over, or nothing for a room opened by its address.
 * Only read, for a first render may be thrown away and done again; `landed` clears it.
 */
export const landingOf = <M extends HomeMode>(mode: M): Landing<M> | null => (landing?.draft.mode === mode ? (landing as Landing<M>) : null);

/** The room is there. */
export function landed(): void {
  landing = null;
}

/** By seat, where its portrait stands; null where nobody does. */
export type SeatPlaces = readonly (PortraitPlace | null)[];

/** A room as the table that takes its place finds it. */
export interface Standing {
  mode: HomeMode;
  seats: () => SeatPlaces;
  /** What of it another room of the same way has as well, by name, and whether it is still what is looked at. */
  things: () => ReadonlyMap<string, Box>;
  inFront: () => boolean;
  /** Its things go out of sight, to come once it is looked at again. */
  hide: () => void;
  /** Everything but the players goes, and `then` opens the table that takes its place. */
  leave: (then: () => void) => void;
}

/** The last is the one on the screen: a room opened from another lies over it. */
const rooms: Standing[] = [];

export function standRoom(room: Standing): () => void {
  rooms.push(room);
  return () => {
    rooms.splice(rooms.indexOf(room), 1);
  };
}

/** Where the room of `mode` on the screen has what the one that takes its place has too, for a first render of that one. */
export function thingsBefore(mode: HomeMode): ReadonlyMap<string, Box> | null {
  const room = rooms[rooms.length - 1];
  return room?.mode === mode && room.inFront() ? room.things() : null;
}

/** Whether a table opened now comes out of a room, so the navigator must not move its screen as well. */
export const comesFromRoom = (): boolean => dived || rooms.length > 0;

/** Opens a table with `open`, out of the room on the screen if there is one. */
export function toTable(open: () => void): void {
  const room = rooms[rooms.length - 1];
  if (!room) {
    open();
    return;
  }
  room.leave(() => {
    bringToTable({ mode: room.mode, seats: room.seats() });
    open();
  });
}

let up = NEVER;
/** A screen that opens later than this after the camera came up from a table was not come up into. */
const FRESH_FOR = 1500;

/** The camera has come up from a table into its room, which stands empty: whichever is opened now brings its things. */
export function cameUp(): void {
  up = performance.now();
  for (const room of rooms) room.hide();
}
export const risenInto = (): boolean => performance.now() - up < FRESH_FOR;

let table: ((leave: () => void) => void) | null = null;

/** The table on the screen: `up` takes the camera up from it into its room, and calls `leave` there. */
export function standTable(up: (leave: () => void) => void): () => void {
  table = up;
  return () => {
    if (table === up) table = null;
  };
}

/** Leaves the table on the screen with `leave`. */
export function fromTable(leave: () => void): void {
  if (table) table(leave);
  else leave();
}

/** Whether the camera itself brings a room in and out, so the navigator must not move its screen as well. */
export const hasFlown = (): boolean => flown;

/** Home, for as long as it lies under the room it flew into, puts the same room up and calls `ready` once it stands there. */
export function awaitReturn(put: typeof home): () => void {
  home = put;
  return () => {
    if (home === put) home = null;
  };
}

/** Flies back out if home is there to fly to. `leave` is what takes the room's own screen away. */
export function flyBack(draft: RoomDraft, leave: () => void): boolean {
  if (!home) return false;
  home(draft, leave);
  return true;
}
