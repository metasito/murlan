// The emoji reactions and ready-made phrases currently on the felt.
//
// A module store rather than a field on OnlineGameContext, for the same reason
// lib/cosmetics.ts is one: an incoming reaction writes twice — once to show it,
// once to drop it — and a field on the context value turns each of those into a
// re-render of the whole table, cards included. The server allows eight
// reactions per ten seconds per seat and broadcasts every one to every client.
// FloatingReactions subscribes here on its own, so the writes reach it and
// nothing else.
//
// Loads under `node --test` — docs/agents/checks.md, "Node's TypeScript loader".
import { useSyncExternalStore } from "react";
import { Reading } from "./tokens.ts";
import type { Speaker } from "../shared/protocol.ts";
import type { Phrase } from "../shared/reactions.ts";

type Said = Speaker & { id: string };
export type TableEmoji = Said & { emoji: string; phrase?: undefined };
export type TablePhrase = Said & { phrase: Phrase; emoji?: undefined };
export type TableReaction = TableEmoji | TablePhrase;

/** How long an emoji stays mounted. It has faded out well before this. */
export const REACTION_TTL_MS = 2500;
/** How long a phrase stays mounted, its fades included. */
export const PHRASE_TTL_MS = Reading.notice;

/** A burst rolls off the oldest rather than piling up on the felt. */
const MAX_ON_SCREEN = 10;

let current: TableReaction[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let nextId = 0;

function emit(): void {
  listeners.forEach((fn) => fn());
}

function keep(next: TableReaction[]): void {
  for (const { id } of current) {
    if (next.some((r) => r.id === id)) continue;
    clearTimeout(timers.get(id));
    timers.delete(id);
  }
  current = next;
  emit();
}

/** Shows a reaction and schedules its own removal. A seat's phrase takes the place of its last one. */
export function pushReaction(reaction: Omit<TableEmoji, "id"> | Omit<TablePhrase, "id">): void {
  const id = `r${nextId++}`;
  const replaces = (r: TableReaction) => reaction.phrase !== undefined && r.phrase !== undefined && r.fromSeat === reaction.fromSeat;
  keep([...current.filter((r) => !replaces(r)).slice(1 - MAX_ON_SCREEN), { ...reaction, id }]);
  timers.set(
    id,
    setTimeout(() => keep(current.filter((r) => r.id !== id)), reaction.phrase === undefined ? REACTION_TTL_MS : PHRASE_TTL_MS)
  );
}

/**
 * Empties the felt and cancels every pending removal with it. The store
 * outlives the provider that feeds it, so leaving a table has to say so —
 * otherwise the next one opens with the last one's emoji still on it.
 */
export function clearReactions(): void {
  if (current.length > 0) keep([]);
}

/** The useSyncExternalStore pair, exported so the store is testable without a renderer. */
export function subscribeToReactions(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The current list. A new array only when it changed, so subscribers settle. */
export function readReactions(): TableReaction[] {
  return current;
}

/** The reactions on screen right now. */
export function useTableReactions(): TableReaction[] {
  return useSyncExternalStore(subscribeToReactions, readReactions, readReactions);
}
