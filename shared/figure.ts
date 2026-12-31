export const FIGURE_HATS = 5;
export const FIGURE_COLOURS = 6;
/** How many figures there are to choose from: a chosen one is its number, hats counted first. The order never changes, since accounts store it. */
export const FIGURE_COUNT = FIGURE_HATS * FIGURE_COLOURS;

/** Whether this version draws it: a later one may know more. */
export const isFigure = (figure: number | null | undefined): figure is number => Number.isInteger(figure) && figure! >= 0 && figure! < FIGURE_COUNT;

/** The figures people chose, by `calledAs`: what the server says of each name it sends (`lib/chosenFigures.ts`). */
export type Chosen = ReadonlyMap<string, number>;
export const NONE_CHOSEN: Chosen = new Map();
/** One name, however it is spaced or cased. */
export const calledAs = (name: string): string => name.trim().toLowerCase();
