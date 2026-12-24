// What the table's two HUD pills say in each state the table can be in, read off the functions the
// table itself calls, with a `t` that returns the key instead of the words, so the content is the
// catalogue keys the metrics measure and no mapping from state to words is written here.
import type { CatalogueRun, NoticeContent, NoticePart } from "../../components/table/noticeWidth.ts";
import { CHIP_KEYS, turnPresentation } from "../../components/turnTimerUi.ts";
import { comboLabel } from "../../components/table/noticeModel.ts";
import { exchangeNotes, type ExchangeView } from "../../components/table/exchangeModel.ts";
import type { ExchangeAnnounceData } from "../../lib/game/sharedGameFlow.ts";
import { createDeck, type Card, type Combination, type GameState } from "../../lib/game/gameEngine.ts";
import type { TFn, TranslationKey } from "../../lib/i18n.ts";
import { CAPTURE_VIEWER_SEAT, captureGameState, type CaptureState } from "../../lib/captureStates.ts";
import { seatDirection, type OpponentSide } from "../../components/seatLayout.ts";
import type { TableState } from "../../components/tableRects.ts";
import { catalogs, templateParts, translate, type Locale } from "../../shared/i18n.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import type { EdgeInsets } from "../../components/tableFrame.ts";
import { pricedWords, type PillWords } from "../../components/table/scorePillModel.ts";

/** The score pill's words for `total` of `target` at `place`, priced as the pill sets them on this window's table. */
export function scoreWords(locale: Locale, window: { width: number; height: number; insets?: EdgeInsets; reactions?: boolean }, { total, target, place }: { total: number; target: number; place: 1 | 2 | 3 | 4 }): PillWords {
  const layout = tableLayout({ insets: { top: 0, bottom: 0, left: 0, right: 0 }, ...window });
  const position = translate(locale, `result.position${place}`);
  const says = layout.pill.brief ? { place: position, of: `/${target}` } : { place: translate(locale, "scorePill.place", { position }), of: translate(locale, "scorePill.of", { target }) };
  return pricedWords(layout.furniture, locale, { ...says, total }, 1, "snapped");
}

export const tagged = ((key: TranslationKey, params?: Record<string, string | number>) =>
  `⟦${key}⟧${Object.values(params ?? {}).map((v) => `⟨${v}⟩`).join("")}`) as TFn;

/** `⟦key⟧⟨slot⟩…` as the one text of one role it is drawn as: its runs, each with the words its slots are filled with. */
export function runsOf(tag: string, role: "text" | "strong"): NoticePart {
  const runs: CatalogueRun[] = [];
  for (const m of tag.matchAll(/⟦([^⟧]+)⟧((?:⟨[^⟩]*⟩)*)/g)) {
    const slots = [...m[2].matchAll(/⟨([^⟩]*)⟩/g)].map((s) => s[1]);
    runs.push({ run: `${role}:${m[1]}`, slots });
  }
  return { runs };
}

const DECK = createDeck();
const card = (rank: string): Card => DECK.find((c) => c.rank === rank && c.suit !== null)!;

export interface ChipScene {
  name: string;
  combo: NoticeContent;
  turn: NoticeContent;
  /** What the exchange says under the pile, when it says anything. */
  note: NoticeContent | null;
}

const CLOCK: NoticePart = { runtime: "strong" };
const DOT: NoticePart = { dot: true };
const ICON: NoticePart = { icon: true };

/** The turn chip for each state the turn can read, with `name` on the move. */
export function turnScenes(name: string): { name: string; turn: NoticeContent }[] {
  const say = (i: { roundOver: boolean; matchOver: boolean; dealing: boolean; mine: boolean }) =>
    turnPresentation({
      roundOver: i.roundOver,
      matchOver: i.matchOver,
      dealing: i.dealing,
      shownTurnIsMine: i.mine,
      onMoveName: name,
      exchange: { chip: null, choiceOpen: false, viewerIsWinner: false, open: false, winnerSeat: null },
      shownTurnSeat: i.mine ? 0 : 1,
      isBot: () => false,
      isMyTurn: i.mine,
      isFinished: false,
      isNewTrick: false,
      holdingForStart: false,
      held: false,
      turnToken: "",
      t: tagged,
    }).chip.text;
  const states = [
    { roundOver: true, matchOver: true, dealing: false, mine: false },
    { roundOver: true, matchOver: false, dealing: false, mine: false },
    { roundOver: false, matchOver: false, dealing: true, mine: false },
    { roundOver: false, matchOver: false, dealing: false, mine: true },
    { roundOver: false, matchOver: false, dealing: false, mine: false },
  ];
  if (new Set(states.map((s) => say(s))).size !== Object.keys(CHIP_KEYS).length) throw new Error("the turn states no longer cover CHIP_KEYS");
  return states.map((s) => ({ name: say(s), turn: [DOT, runsOf(say(s), "text"), CLOCK] }));
}

/** The bar's right half for a play on top of the pile: its cards and what it is called. */
export function comboScene(combo: Combination | null, locale: Locale): NoticeContent {
  const name = comboLabel(combo, ((key: TranslationKey, params) => translate(locale, key, params)) as TFn);
  return name === null || combo === null ? [] : [{ play: { cards: combo.cards.length, name } }];
}

/** Each chair's view of an open exchange between two players called `name`. */
const views = (name: string): Record<"winner" | "loser" | "watcher", ExchangeView> => {
  const player = { name } as never;
  const open = { open: true, winner: player, loser: player, cardFromLoser: card("3") } as const;
  return {
    winner: { ...open, viewerIsWinner: true, viewerIsLoser: false, winnerSeat: 0 },
    loser: { ...open, viewerIsWinner: false, viewerIsLoser: true, winnerSeat: 1 },
    watcher: { ...open, viewerIsWinner: false, viewerIsLoser: false, winnerSeat: 1 },
  };
};
const CLOSED: ExchangeView = { open: false, viewerIsWinner: false, viewerIsLoser: false, winner: null, loser: null };

/** Every exchange the table announces, from each chair, as the pair of pills it draws together. */
export function exchangeScenes(name: string, cards: { received: Card; given?: Card } = { received: card("K") }, locale: Locale = "it"): ChipScene[] {
  // A card is named in a slot, as a word of the locale: a Joker's name, which a slot cannot carry as a key.
  const t = ((key: TranslationKey, params?: Record<string, string | number>) => (key.startsWith("cardView.") ? catalogs[locale][key] : tagged(key, params))) as TFn;
  const players = [{ name }, { name }, { name }];
  const out: ChipScene[] = [];
  const announce = (winnerIdx: number, loserIdx: number, extra: Partial<ExchangeAnnounceData>): ExchangeAnnounceData => ({
    winnerName: name,
    loserName: name,
    winnerIdx,
    loserIdx,
    twoJokers: false,
    oneWay: false,
    ...extra,
  });
  for (const [seat, view] of Object.entries(views(name)) as ["winner" | "loser" | "watcher", ExchangeView][]) {
    const winnerIdx = seat === "winner" ? 0 : 1;
    const loserIdx = seat === "loser" ? 0 : 2;
    const shapes: [string, ExchangeAnnounceData][] = [
      ["twoJokers", announce(winnerIdx, loserIdx, { twoJokers: true })],
      ["oneWay", announce(winnerIdx, loserIdx, { oneWay: true, cardReceived: cards.received })],
      ["give", announce(winnerIdx, loserIdx, { cardReceived: cards.received, cardGiven: cards.given ?? card("4") })],
    ];
    for (const [shape, shown] of shapes) {
      // The choice opens only once the received card has landed (`choiceOpensAt`), so the card's note and the choice never share a stage.
      for (const { label, stages, live } of [
        { label: "receive", stages: { key: "", receive: "rest", give: "waiting", ready: false }, live: view },
        { label: "choice", stages: { key: "", receive: "landed", give: "waiting", ready: true }, live: view },
      ] as const) {
        const { chip, pillNote } = exchangeNotes({ shown, stages, live: shown.twoJokers ? CLOSED : live, players, viewerSeat: 0, spectating: false, t });
        if (chip === null) continue;
        out.push({
          name: `${shape} as ${seat}, ${label}`,
          combo: [],
          turn: [DOT, runsOf(chip, "text"), CLOCK],
          note: pillNote ? (pillNote.joker ? [ICON, runsOf(pillNote.text, "text")] : [runsOf(pillNote.text, "text")]) : null,
        });
      }
    }
  }
  return out;
}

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
  game.players.forEach((p, seat) => {
    const dir = seatDirection(seat, CAPTURE_VIEWER_SEAT, game.players.length);
    if (dir !== "bottom") seats[dir as OpponentSide] = { name: p.name, cards: p.hand.length };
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
    },
  };
}

/** The words a pill's content reads in `locale`, as its plate's text would. */
export function wordsOf(content: NoticeContent, locale: Locale): string {
  return content
    .map((part) => {
      if ("play" in part) return part.play.name;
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

/**
 * The pills a table draws, picked by the words they read: the content whose words are the plate's
 * text, with the clock's digits as they read when it was measured. An exchange's pills are the ones
 * `exchangeScenes` says for a table whose every seat is called `exchangeName`. Null for a pill whose
 * words no scene here says.
 */
export function drawnChips(
  table: DrawnTable,
  locale: Locale,
  read: { combo: string; turn: string; note: string },
  exchangeName?: string,
  exchangeCards?: { received: Card; given?: Card }
): { combo: NoticeContent | null; turn: NoticeContent | null; note: NoticeContent | null } {
  const exchange = exchangeName === undefined ? [] : exchangeScenes(exchangeName, exchangeCards, locale);
  const combos = [
    comboScene(table.game.lastPlayedCombination, locale),
    ...exchange.map((s) => s.combo),
  ];
  // A bar too narrow for even the last play's name leaves its half empty; the solver says whether this one is.
  const combo = read.combo === "" ? combos[0] : combos.find((c) => wordsOf(c, locale) === read.combo);
  const digits = read.turn.match(/\d+$/)?.[0];
  const turn = [...turnScenes(table.onMove), ...exchange]
    .map((s) => [...s.turn.slice(0, -1), ...(digits ? [{ runtime: "strong", text: digits } as const] : [])])
    .find((c) => wordsOf(c, locale) === read.turn);
  const note = read.note === "" ? [] : exchange.flatMap((s) => (s.note ? [s.note] : [])).filter((n) => wordsOf(n, locale) === read.note);
  return { combo: combo ?? null, turn: turn ?? null, note: note[0] ?? null };
}

/** The tablets the table's rects are held to beside the phones: a 4:3 screen and the largest iPad. */
export const TABLETS = [
  { name: "4:3 tablet", width: 1024, height: 768 },
  { name: "iPad Pro", width: 1366, height: 1024 },
] as const;
