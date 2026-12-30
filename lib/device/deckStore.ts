/**
 * The music decks the native engine wants mounted. A loop streams from its file through react-native-audio-api's
 * `<Audio>` tag, whose public API is the only way to a file source, so `MusicHost` renders what the engine lists here.
 */
import type { ComponentType } from "react";
import type { Audio, AudioContext } from "react-native-audio-api";

export type DeckElement = Parameters<AudioContext["createMediaElementSource"]>[0];

export interface DeckRequest {
  key: number;
  /** The library's tag, handed over by the engine, which alone imports it (ADR-0009). */
  Tag: typeof Audio;
  /** Reports the length the tag loaded; rendered inside it. */
  Probe: ComponentType<{ report(seconds: number): void }>;
  uri: string;
  context: AudioContext;
  ready(element: DeckElement, seconds: number): void;
  failed(): void;
}

let decks: readonly DeckRequest[] = [];
const listeners = new Set<() => void>();

function set(next: readonly DeckRequest[]): void {
  decks = next;
  for (const listener of listeners) listener();
}

export const mountDeck = (deck: DeckRequest) => set([...decks, deck]);
export const unmountDeck = (key: number) => set(decks.filter((d) => d.key !== key));
export const mountedDecks = () => decks;

export function subscribeDecks(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
