// A player's name keeps to one line: set smaller first, and cut only below the least size.
// JSX-free — docs/agents/checks.md, "Node's TypeScript loader".

/** A letter's share of its size, over a whole name. */
const LETTER = 0.56;
const LEAST = 12;

export const nameWidth = (name: string, size: number): number => name.length * LETTER * size;

export const nameFits = (name: string, room: number): boolean => nameWidth(name, LEAST) <= room;

export const nameFit = (name: string, room: number, size: number): number => Math.max(LEAST, Math.min(size, room / nameWidth(name || " ", 1)));
