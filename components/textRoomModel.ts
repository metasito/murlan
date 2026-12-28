// The rooms and home have a place for everything, drawn for text a little larger than usual. Past that they
// get taller and scroll, so that text grows as far as the player has set it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_TALL, type HomeLayout } from "./homeCardField.ts";

/** Larger text also breaks into more lines. */
const MORE_LINES = 1.35;

/** The text size the rooms and home are drawn for; past it they stand taller. Not the table's cap: those words are uncapped here. */
const DRAWN_FOR = 1.2;

/** How many times as tall a room stands for text set `fontScale` large: 1 while everything fits. */
export const textRoom = (fontScale: number): number => (fontScale > DRAWN_FOR ? (fontScale / DRAWN_FOR) ** MORE_LINES : 1);

const DOWN = new Set(["y", "h", "labelY", "rowH", "keyH"]);
/** These belong to a portrait's foot, which stays as large as it is. */
const UNDER_PORTRAIT = new Set(["nameY", "keyY"]);
/** The way back holds no words, and the title starts beside it. */
const STAYS = new Set(["back", "title"]);

function taller(value: unknown, by: number): unknown {
  if (Array.isArray(value)) return value.map((item) => taller(item, by));
  if (value === null || typeof value !== "object") return value;
  const box = value as Record<string, unknown>;
  const foot = typeof box.w === "number" ? box.w * CARD_TALL : 0;
  return Object.fromEntries(
    Object.entries(box).map(([key, of]) => {
      if (STAYS.has(key)) return [key, of];
      if (typeof of !== "number") return [key, taller(of, by)];
      if (UNDER_PORTRAIT.has(key)) return [key, foot + (of - foot) * by];
      return [key, DOWN.has(key) ? of * by : of];
    })
  );
}

/** A room's layout `by` times as tall: everything keeps its width, its order and its portraits. */
export const tallRoom = <T extends object>(layout: T, by: number): T => (by === 1 ? layout : (taller(layout, by) as T));

/** Home's, whose cards and logo stay where they are: the words, the button and the links come one under the other. */
export function tallHome(layout: HomeLayout, by: number): HomeLayout {
  if (by === 1) return layout;
  const { words, action, links, cards } = layout;
  const wordsH = words.h * by;
  const actionY = words.y + wordsH + (action.y - words.y - words.h);
  const actionH = action.h * by;
  return {
    ...layout,
    words: { ...words, h: wordsH, lineW: words.w },
    action: { ...action, y: actionY, w: Math.max(action.w, words.w), h: actionH },
    links: { ...links, y: Math.max(actionY + actionH, cards.front.y + cards.front.h) + (layout.landscape ? 12 : links.y - action.y - action.h) },
  };
}
