// The whole table in words, for a screen reader.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { LastMove } from "../lib/game/gameEngine.ts";
import { turnState, type TurnState } from "./turnTimerUi.ts";

// ─── Screen-reader description ─────────────────────────────────────────────────
//
// The whole table in words. Every phrase arrives already translated from
// GameTable.tsx, so this stays testable under `node --test` with no i18n
// runtime. Ordered by tactical importance to someone who cannot see the board:
// whose turn, what was last played and by whom, each opponent's card count,
// then the viewer's own hand size.

export interface TableA11yOpponent {
  name: string;
  cardCount: number;
}

export interface TableA11yLastPlay {
  /** Already-translated description of the play, e.g. "coppia di 8". */
  label: string;
  byViewer: boolean;
  /** Ignored when `byViewer` is true. */
  byName: string;
}

export interface TableA11yExchange {
  open: boolean;
  viewerIsWinner: boolean;
  viewerIsLoser: boolean;
  /** Ignored unless `viewerIsLoser`. */
  winnerName: string;
  /** Ignored unless `viewerIsWinner`. */
  loserName: string;
}

export interface TableA11yStrings {
  yourTurn: string;
  turnOf: (name: string) => string;
  emptyTable: string;
  youPlayed: (label: string) => string;
  playerPlayed: (name: string, label: string) => string;
  playerPassed: (name: string) => string;
  opponentCardCount: (name: string, count: number) => string;
  yourCardCount: (count: number) => string;
  exchangeGiveCard: (loserName: string) => string;
  exchangeWaitForCard: (winnerName: string) => string;
  roundOver: string;
  matchOver: string;
  dealing: string;
}

export interface TableA11yInput {
  isMyTurn: boolean;
  /** Ignored when `isMyTurn` is true. */
  currentTurnName: string;
  /** Null for whoever only watches: every seat is then among `opponents`. */
  myCardCount: number | null;
  /** Null when nobody has led the round yet. */
  lastPlay: TableA11yLastPlay | null;
  /** Every player but the viewer. */
  opponents: TableA11yOpponent[];
  exchange?: TableA11yExchange;
  /** The round is over and its ending still holds the table: nobody is on move. */
  roundOver?: boolean;
  /** Read only with `roundOver`: that round was the match's last. */
  matchOver?: boolean;
  dealing?: boolean;
}

/** What the exchange asks of the viewer, or whose turn it is, or that nobody is on move. */
function turnSentence(input: TableA11yInput, strings: TableA11yStrings): string {
  const state = turnState({
    roundOver: input.roundOver ?? false,
    matchOver: input.matchOver ?? false,
    dealing: input.dealing ?? false,
    viewerOnMove: input.isMyTurn,
  });
  const exchange = input.exchange;
  const asked = exchange?.open && (exchange.viewerIsWinner || exchange.viewerIsLoser) ? exchange : undefined;
  const onMove = asked
    ? () => (asked.viewerIsWinner ? strings.exchangeGiveCard(asked.loserName) : strings.exchangeWaitForCard(asked.winnerName))
    : undefined;
  const said: Record<TurnState, () => string> = {
    matchOver: () => strings.matchOver,
    roundOver: () => strings.roundOver,
    dealing: () => strings.dealing,
    yourTurn: onMove ?? (() => strings.yourTurn),
    turnOf: onMove ?? (() => strings.turnOf(input.currentTurnName)),
  };
  return said[state]();
}

function playSentence(play: TableA11yLastPlay, strings: TableA11yStrings): string {
  return play.byViewer ? strings.youPlayed(play.label) : strings.playerPlayed(play.byName, play.label);
}

/**
 * Assembles the table into one sentence-per-fact description, in the fixed
 * priority order above. The exchange phase (§10 of docs/product/GAME-RULES.md) replaces
 * the turn sentence for whichever of the two players it actually concerns —
 * a bystander mid-exchange just sees the ordinary turn state, since nothing
 * is asked of them.
 */
export function describeTableForA11y(input: TableA11yInput, strings: TableA11yStrings): string {
  const parts: string[] = [turnSentence(input, strings)];

  parts.push(input.lastPlay ? playSentence(input.lastPlay, strings) : strings.emptyTable);

  for (const opp of input.opponents) {
    parts.push(strings.opponentCardCount(opp.name, opp.cardCount));
  }

  if (input.myCardCount !== null) parts.push(strings.yourCardCount(input.myCardCount));

  return parts.join(" ");
}

/** A table state as the announcer compares it with the one before. */
export interface TableNews extends TableA11yInput {
  /** The viewer's turn, which a standing pass will answer: it is not called. */
  turnAnswered?: boolean;
  move: LastMove;
  viewerSeat: number;
  /** Who made `move`; unread for a deal. */
  mover: { name: string; isViewer: boolean; cardCount: number };
}

/** At this many cards or fewer, a play is followed by how many its player has left. */
const COUNT_SPOKEN_AT = 3;

/** What is said, and the others' moves since the viewer's last turn: a quick table replaces a move's words before a reader has got to them, so the turn repeats them. */
export interface TableSaid {
  text: string;
  since: readonly string[];
}

/**
 * What changed on the way from `prev` to `next`: the play or the pass, then whose turn it is, and as the
 * viewer's comes round, all that was played since their last. A state not one move from the last (the first
 * one, a deal, a rewind, a catch-up, another player at the same device) says where the table stands instead.
 * The viewer's own pass is the float's to say.
 */
export function announceTable(prev: TableNews | null, next: TableNews, strings: TableA11yStrings, since: readonly string[] = []): TableSaid {
  const turnOf = (news: TableNews) => (news.turnAnswered ? "" : turnSentence(news, strings));
  const turn = turnOf(next);
  const called = next.isMyTurn && !next.turnAnswered;
  const steps = prev ? next.move.seq - prev.move.seq : -1;
  if (!prev || prev.viewerSeat !== next.viewerSeat || steps < 0 || steps > 1) {
    return { text: [turn, next.lastPlay && playSentence(next.lastPlay, strings)].filter(Boolean).join(" "), since: [] };
  }
  const parts: string[] = [];
  if (steps === 1 && next.move.kind === "play" && next.lastPlay) {
    parts.push(playSentence(next.lastPlay, strings));
    const { name, isViewer, cardCount } = next.mover;
    if (!isViewer && cardCount > 0 && cardCount <= COUNT_SPOKEN_AT) parts.push(strings.opponentCardCount(name, cardCount));
  }
  if (steps === 1 && next.move.kind === "pass") {
    if (!next.mover.isViewer) parts.push(strings.playerPassed(next.mover.name));
    if (!next.lastPlay && !next.roundOver) parts.push(strings.emptyTable);
  }
  const heard = steps === 1 && next.mover.isViewer ? [] : [...since, ...parts];
  const said = called && steps === 1 ? heard : parts;
  return {
    text: (turn === "" || turn === turnOf(prev) ? said : [...said, turn]).join(" "),
    since: called || next.roundOver ? [] : heard,
  };
}
