import { useSyncExternalStore } from "react";
import { FIGURE_COUNT } from "../shared/figure.ts";
import { calledAs, NONE_CHOSEN, type Chosen } from "../components/parts/figureModel.ts";

let chosen: Chosen = NONE_CHOSEN;
const readers = new Set<() => void>();

const NAMES = ["username", "fromUsername", "name"] as const;

/** A later version may know more figures than this one draws. */
const drawable = (figure: number | null): figure is number => figure !== null && Number.isInteger(figure) && figure >= 0 && figure < FIGURE_COUNT;

/** Every account `said` names, with the figure it says they chose, however deep in it. A name without one says nothing. */
function* named(said: unknown): Generator<[name: string, figure: number | null]> {
  if (typeof said !== "object" || said === null) return;
  if ("figure" in said && (said.figure === null || typeof said.figure === "number")) {
    const row = said as Record<string, unknown>;
    const name = NAMES.map((key) => row[key]).find((value) => typeof value === "string");
    if (typeof name === "string") yield [calledAs(name), drawable(said.figure) ? said.figure : null];
  }
  for (const held of Object.values(said)) yield* named(held);
}

/** Keeps what an answer of the server says people are drawn as, before anything draws them. */
export function learnFigures(said: unknown): void {
  let next: Map<string, number> | undefined;
  for (const [name, figure] of named(said)) {
    if ((next ?? chosen).get(name) === (figure ?? undefined)) continue;
    next ??= new Map(chosen);
    if (figure === null) next.delete(name);
    else next.set(name, figure);
  }
  if (!next) return;
  chosen = next;
  for (const read of readers) read();
}

const read = () => chosen;
const watch = (reader: () => void) => {
  readers.add(reader);
  return () => void readers.delete(reader);
};

/** For `figureOf` and `figuresAt`, wherever people are drawn. */
export const useChosenFigures = (): Chosen => useSyncExternalStore(watch, read, read);
