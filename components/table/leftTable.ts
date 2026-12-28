// A table being left: the camera looks up from it into its room, and whatever is opened there next is told that it came up.
type Up = (leave: () => void) => void;
let table: Up | null = null;

/** The table on the screen: `up` takes the camera up from it into its room, and calls `leave` there. */
export function standTable(up: Up): () => void {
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

const NEVER = -Infinity;
/** A screen that opens later than this after the camera came up was not come up into. */
const FRESH_FOR = 1500;
let up = NEVER;
const rooms = new Set<() => void>();

/** The camera has come up from a table into its room, which stands empty: whichever is opened now brings its things. */
export function cameUp(): void {
  up = performance.now();
  for (const empty of rooms) empty();
}
/** It goes on, past the room. */
export function wentPast(): void {
  up = NEVER;
}
export const cameUpInto = (): boolean => performance.now() - up < FRESH_FOR;

/** A room under the table: `empty` takes its things out of sight, to come once it is looked at again. */
export function whenCameUp(empty: () => void): () => void {
  rooms.add(empty);
  return () => void rooms.delete(empty);
}
