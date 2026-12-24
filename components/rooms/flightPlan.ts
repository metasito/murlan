// What the camera carries between home and the room it flies into: each is its own route, so what was
// set in the one is handed to the other through here, once.
import type { TableDraft } from "@/components/rooms/useTableSetup";

export interface Landing {
  draft: TableDraft;
  /** The start was pressed before the camera had arrived. */
  start: boolean;
}

let landing: Landing | null = null;
let flown = false;
let home: ((draft: TableDraft, ready: () => void) => void) | null = null;

/** Home hands over the room it has just flown into. */
export function land(at: Landing): void {
  landing = at;
  flown = true;
}

/** Home is what is looked at again. */
export function backHome(): void {
  flown = false;
}

/** The room's side: what home handed over, or nothing for a room opened by its address. */
export function takeLanding(): Landing | null {
  const at = landing;
  landing = null;
  return at;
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
export function flyBack(draft: TableDraft, leave: () => void): boolean {
  if (!home) return false;
  home(draft, leave);
  return true;
}
