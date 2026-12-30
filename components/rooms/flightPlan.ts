// What the camera carries between home and the room it flies into: each is its own route, so what was
// set in the one is handed to the other through here, once.
import { Platform } from "react-native";
import { getFocusedRouteNameFromRoute } from "expo-router/react-navigation";
import { CAMERA_MS } from "@/components/parts/camera";
import { bringToTable, type PortraitPlace } from "@/components/table/arrivalModel";
import type { Box } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import { wentPast } from "@/components/table/leftTable";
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

let risen: HomeMode | null = null;

/** Called as a table is left for home: it opens on the way to play that table was of, and the camera comes up out of its card. */
export function riseInto(mode: HomeMode): void {
  risen = mode;
  wentPast();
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

const HANDED_OVER = Platform.OS === "ios" ? ({ animation: "fade", animationDuration: CAMERA_MS.handOver } as const) : ({ animation: "none" } as const);

/** What the navigator does with a room's screen: nothing of its own where the camera itself brings it in and out. */
export const flownScreen = () => (flown ? HANDED_OVER : {});

/** A table's screen: a finger sliding along the hand is never the system's way back, which is the table's own key. */
export const tableScreen = () => ({ gestureEnabled: false, ...(comesFromRoom() ? ({ animation: "none" } as const) : {}) });

/** The online pages' own screen. Where the page inside refuses the swipe, this one is asked next, and home lies under it. */
export const onlineScreen = ({ route }: { route: Parameters<typeof getFocusedRouteNameFromRoute>[0] }) => ({
  ...flownScreen(),
  gestureEnabled: !["game", "quickmatch"].includes(getFocusedRouteNameFromRoute(route) ?? ""),
});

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
