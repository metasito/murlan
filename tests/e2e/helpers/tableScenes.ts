// The states a table is held to its rects in, and what its sentence and its slab say there.
import type { CatalogueRun, NoticeContent, NoticePart } from "../../../components/table/noticeWidth.ts";
import { passedSeats } from "../../../components/passes.ts";
import type { GameState } from "../../../lib/game/gameEngine.ts";
import type { TranslationKey } from "../../../lib/i18n.ts";
import { CAPTURE_VIEWER_SEAT, captureGameState, type CaptureState } from "../../../lib/captureStates.ts";
import { seatDirection, type OpponentSide } from "../../../components/seatLayout.ts";
import type { TableState } from "../../../components/tableRects.ts";
import { catalogs, templateParts, translate, type Locale } from "../../../shared/i18n.ts";
import { tableLayout } from "../../../components/tableLayout.ts";
import type { EdgeInsets } from "../../../components/tableFrame.ts";
import { pricedWords, type PillWords } from "../../../components/table/scorePillModel.ts";

/** The score pill's words for `total` of `target` at `place`, priced as the pill sets them on this window's table. */
export function scoreWords(locale: Locale, window: { width: number; height: number; insets?: EdgeInsets; reactions?: boolean }, { total, target, place }: { total: number; target: number; place: 1 | 2 | 3 | 4 }): PillWords {
  const layout = tableLayout({ insets: { top: 0, bottom: 0, left: 0, right: 0 }, ...window });
  const position = translate(locale, `result.position${place}`);
  const says = layout.pill.brief ? { place: position, of: `/${target}` } : { place: translate(locale, "scorePill.place", { position }), of: translate(locale, "scorePill.of", { target }) };
  return pricedWords(layout.furniture, locale, { ...says, total }, 1, "snapped");
}

/** `⟦key⟧⟨slot⟩…` as the one text of one role it is drawn as: its runs, each with the words its slots are filled with. */
export function runsOf(tag: string, role: "text" | "strong"): NoticePart {
  const runs: CatalogueRun[] = [];
  for (const m of tag.matchAll(/⟦([^⟧]+)⟧((?:⟨[^⟩]*⟩)*)/g)) {
    const slots = [...m[2].matchAll(/⟨([^⟩]*)⟩/g)].map((s) => s[1]);
    runs.push({ run: `${role}:${m[1]}`, slots });
  }
  return { runs };
}

const DOT: NoticePart = { dot: true };

/** What the table's sentence says of the viewer's own link; while it is down a slab says it, over a table at rest. */
export const LINK_SCENES: readonly { name: string; turn: NoticeContent }[] = [{ name: "onlineGame.backOnline", turn: [DOT, runsOf("⟦onlineGame.backOnline⟧", "text")] }];

/** What an exchange has its slab for. */
export const EXCHANGES = ["pass", "ask"] as const;

export interface DrawnTable {
  game: GameState;
  base: Omit<TableState, "chips">;
  onMove: string;
  lastBy: string | null;
}

/** A captured state as the table draws it, the HUD pills aside. */
export function capturedTable(state: CaptureState): DrawnTable {
  return gameTable(captureGameState(state));
}

/** A game as the table draws it from the viewer's chair, the HUD pills aside. */
export function gameTable(game: GameState): DrawnTable {
  const seats: TableState["seats"] = { top: null, left: null, right: null };
  const passed = passedSeats({ ...game, outOfCards: game.players.map((p) => p.hand.length === 0) });
  game.players.forEach((p, seat) => {
    const dir = seatDirection(seat, CAPTURE_VIEWER_SEAT, game.players.length);
    const partner = p.team !== undefined && p.team === game.players[CAPTURE_VIEWER_SEAT].team;
    if (dir !== "bottom") seats[dir as OpponentSide] = { name: p.name, cards: p.hand.length, partner, onTurn: game.currentTurnIndex === seat, ...(passed.includes(seat) && { badge: { kind: "passed" } }) };
  });
  const viewer = game.players[CAPTURE_VIEWER_SEAT];
  const combo = game.lastPlayedCombination;
  return {
    game,
    onMove: game.players[game.currentTurnIndex]?.name ?? "",
    lastBy: combo ? (game.players[game.lastPlayedBy]?.name ?? null) : null,
    base: {
      seats,
      hand: { cards: viewer.hand.length, onTurn: game.currentTurnIndex === CAPTURE_VIEWER_SEAT, faceDown: false },
      pile: combo?.cards.length ?? 0,
      ...(combo && { pileFrom: seatDirection(game.lastPlayedBy, CAPTURE_VIEWER_SEAT, game.players.length) }),
    },
  };
}

/** The words a pill's content reads in `locale`, as its plate's text would. */
export function wordsOf(content: NoticeContent, locale: Locale): string {
  return content
    .map((part) => {
      if (!("runtime" in part || "runs" in part)) return "";
      if ("runtime" in part) return part.text ?? "";
      return part.runs
        .map(({ run, slots }) => {
          const { runs } = templateParts(catalogs[locale][run.slice(run.indexOf(":") + 1) as TranslationKey]);
          return runs.map((r, i) => r + (slots?.[i] ?? "")).join("");
        })
        .join("");
    })
    .join("");
}

/** The sentence a table draws, picked by the words it reads; null for words no scene here says. */
export function drawnSentence(locale: Locale, read: string): NoticeContent | null {
  return read === "" ? [] : (LINK_SCENES.map((s) => s.turn).find((c) => wordsOf(c, locale) === read) ?? null);
}

/** The tablets the table's rects are held to beside the phones: a 4:3 screen and the largest iPad. */
export const TABLETS = [
  { name: "4:3 tablet", width: 1024, height: 768 },
  { name: "iPad Pro", width: 1366, height: 1024 },
] as const;
