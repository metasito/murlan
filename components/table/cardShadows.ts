// The kinds of card the browser harness tells apart by the shadow each casts.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { CardRect } from "./cardRects.ts";

export type ShadowKind = "face" | "back" | "fan";
/** `cast` is every face's and back's; a seat fan's backs cast nothing. */
export type ShadowPath = "cast" | ShadowKind;

export function shadowKind(key: string, rect: Pick<CardRect, "back">): ShadowKind {
  if (key.startsWith("fan:")) return "fan";
  return rect.back ? "back" : "face";
}
