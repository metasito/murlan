// tests/ui-rules/tableRects.test.ts — the table's rects, from `tableRects`, keep the rules in
// TABLE_RULES on every viewport, safe area, locale and state. Pure math over the solver; that the
// solver is where the browser draws things is tests/e2e/tableRects.spec.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ALL_CAPTURE_STATES } from "../../lib/captureStates.ts";
import { SUPPORTED_LOCALES } from "../../shared/i18n.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { brokenRules, crowded, DRAWN_NAMES, intersects, RECT_NAMES, TABLE_RULES, tableRects, type TableState } from "../../components/tableRects.ts";
import { transportSize } from "../../components/replayDock.ts";
import type { EdgeInsets } from "../../components/tableFrame.ts";
import type { SeatMarkState } from "../../components/table/seatWords.ts";
import type { NoticeContent } from "../../components/table/noticeWidth.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { INSETS } from "../helpers/tableMatrix.ts";
import { capturedTable, EXCHANGES, LINK_SCENES, scoreWords, TABLETS } from "../e2e/helpers/tableScenes.ts";

const VIEWPORTS = [...PHONES, ...TABLETS];

const captured = () => ALL_CAPTURE_STATES.map((state) => ({ id: state.id, ...capturedTable(state) }));
const longest = (names: string[]) => names.reduce((a, b) => ([...b].length > [...a].length ? b : a));

const LONGEST_BOT = longest(captured().flatMap((s) => s.game.players.map((p) => p.name)));
const FULL = { top: { name: LONGEST_BOT, cards: 13 }, left: { name: LONGEST_BOT, cards: 13 }, right: { name: LONGEST_BOT, cards: 13 } };
const EXTREMES: Omit<TableState, "chips">[] = [];
for (const hand of [0, 1, 13, 18])
  for (const pile of [0, 1, 5, 12, 13])
    for (const pileFrom of pile === 0 ? (["bottom"] as const) : (["bottom", "left", "right"] as const)) EXTREMES.push({ seats: FULL, hand: { cards: hand, onTurn: true, faceDown: false }, pile, pileFrom });
/** The widest name an account may take, on the move. */
const LONGEST_USERNAME = "W".repeat(USERNAME_MAX);
/** A score of three digits, at the place English spells widest. */
const LONGEST_SCORE = { total: 100, target: 101, place: 2 } as const;
/** The exchange is announced over a fresh deal: every seat full, the pile empty. */
const DEALT: Omit<TableState, "chips"> = { seats: FULL, hand: { cards: 13, onTurn: true, faceDown: false }, pile: 0 };
/** Every seat's mark. */
const BADGES: readonly SeatMarkState[] = [{ kind: "passed" }, { kind: "away" }];
const badgedSeats = (badge: SeatMarkState): TableState["seats"] => ({ top: { ...FULL.top, badge }, left: { ...FULL.left, badge }, right: { ...FULL.right, badge } });
/** More than a table shows, where one seat at a time is on move. */
const RAISED: TableState["seats"] = { top: { ...FULL.top, onTurn: true }, left: { ...FULL.left, onTurn: true }, right: { ...FULL.right, onTurn: true } };

/** A pill's content as the keys and slots it reads, the opponent's name as `⟨name⟩`. */
const tagOf = (content: NoticeContent) =>
  content
    .map((p) => ("runs" in p ? p.runs.map((r) => `⟦${r.run.slice(r.run.indexOf(":") + 1)}⟧${(r.slots ?? []).map((v) => `⟨${v}⟩`).join("")}`).join("") : "runtime" in p ? "⟨name⟩" : ""))
    .join("");

/** The side chairs as the fans and names they draw: `cards name` from the left, the top, the right. */
const seatsOf = (seats: TableState["seats"]) =>
  (["left", "top", "right"] as const).map((dir) => (seats[dir] ? `${seats[dir].cards} ${seats[dir].name}` : "empty")).join(" / ");

interface Case { label: string; width: number; height: number; insets: EdgeInsets; reactions: boolean; locale: (typeof SUPPORTED_LOCALES)[number]; state: TableState }

function* cases(): Generator<Case> {
  const states = captured();
  for (const vp of VIEWPORTS)
    for (const [inset, insets] of Object.entries(INSETS))
      for (const locale of SUPPORTED_LOCALES) {
        const reactions = locale !== "en";
        const score = scoreWords(locale, { ...vp, insets, reactions }, LONGEST_SCORE);
        const at = (scene: string, state: TableState): Case => ({
          label: `${vp.name} (${vp.width}x${vp.height}), ${inset}, ${locale}${reactions ? ", reactions" : ""}, ${scene}, seats ${seatsOf(state.seats)}, hand ${state.hand.cards}, pile ${state.pile} from ${state.pileFrom}, turn ${tagOf(state.chips.turn)}`,
          ...vp,
          insets,
          reactions,
          locale,
          state: { ...state, chips: { ...state.chips, score } },
        });
        for (const s of states) for (const { turn } of [{ turn: [] }, ...LINK_SCENES]) yield at(s.id, { ...s.base, chips: { turn } });
        for (const base of EXTREMES) yield at("extreme", { ...base, chips: { turn: [] } });
        for (const exchange of EXCHANGES) yield at(`exchange ${exchange}`, { ...DEALT, exchange, chips: { turn: [] } });
        yield at("hands held up", { ...DEALT, seats: RAISED, chips: { turn: [] } });
        for (const badge of BADGES) yield at(`badged ${badge.kind}`, { ...DEALT, seats: badgedSeats(badge), chips: { turn: [] } });
      }
}

interface Known {
  defect: string;
  /** Where it is tracked: `#1988 item N`. */
  ticket: `#1988 item ${number}`;
  /** Each rule with the number of cases that break it today. */
  breaks: Readonly<Record<string, number>>;
  /** The cases it covers, each of which breaks one of its rules. */
  where: readonly RegExp[];
}

/**
 * What the table on main breaks, each found by this test and none fixed here. A break outside an
 * entry is red; so is a case an entry covers that keeps all its rules, and a rule of an entry broken
 * more or fewer times than it says, so a fix has to narrow the entry and the list only shrinks.
 */
const KNOWN: readonly Known[] = [];

describe("the table keeps its rules", () => {
  test("the matrix covers what it says", () => {
    const all = [...cases()];
    assert.ok(all.length > 5000, `only ${all.length} cases`);
    assert.equal(new Set(all.map((c) => c.locale)).size, 3);
    assert.deepEqual(new Set(all.map((c) => `${c.width}x${c.height}`)), new Set(VIEWPORTS.map((v) => `${v.width}x${v.height}`)));
    assert.ok(captured().length >= 13, "the capture list shrank");
    const seen = new Set<string>();
    for (const c of all.slice(0, 2000)) for (const name of RECT_NAMES) if (tableRects(c).rects[name]) seen.add(name);
    assert.deepEqual([...seen].sort(), [...RECT_NAMES].sort());
  });

  test("on every viewport, safe area, locale and state", () => {
    const unknown: string[] = [];
    const kept: string[] = [];
    const counted = new Map(KNOWN.map((k) => [k, Object.fromEntries(Object.keys(k.breaks).map((rule) => [rule, 0]))]));
    const used = new Set<RegExp>();
    for (const c of cases()) {
      const broken = brokenRules(tableRects(c));
      for (const k of KNOWN) {
        const where = k.where.find((w) => w.test(c.label));
        if (!where) continue;
        used.add(where);
        if (!broken.some((rule) => rule in k.breaks)) kept.push(`${k.ticket} ${where}: ${c.label}`);
      }
      for (const rule of broken) {
        const known = KNOWN.find((k) => rule in k.breaks && k.where.some((w) => w.test(c.label)));
        if (known) counted.get(known)![rule]++;
        else unknown.push(`${c.label}: ${rule}`);
      }
    }
    assert.deepEqual(unknown.slice(0, 20), [], `${unknown.length} broken`);
    assert.deepEqual(kept.slice(0, 20), [], `${kept.length} cases an entry covers keep its rules`);
    assert.deepEqual(KNOWN.flatMap((k) => k.where.filter((w) => !used.has(w)).map(String)), [], "an entry covers no case");
    for (const k of KNOWN) assert.deepEqual(counted.get(k), k.breaks, `${k.ticket}: ${k.defect}`);
  });
});

/** Every window a table is looked at on, small phone to desktop. */
const LOOKED_AT = [[568, 320], [640, 360], [667, 375], [740, 360], [844, 390], [932, 430], [1024, 768], [1180, 820], [1440, 900]] as const;
/** The fullest each seat gets: the longest name with a hand, with a last card, with each mark, and gone out, a partner too. */
const SEATED = [undefined, ...BADGES].flatMap((badge) => [false, true].map((partner) => ({ name: "Massimiliano_Ferr_87", cards: badge ? 1 : 13, badge, partner, onTurn: !badge })));

test("nothing on the table stands on anything else: every two things drawn are clear of each other, of the rim and of the glass", () => {
  const near: string[] = [];
  const seen = new Set<string>();
  let looked = 0;
  for (const [width, height] of LOOKED_AT)
    for (const [inset, insets] of Object.entries(INSETS))
      for (const locale of SUPPORTED_LOCALES)
        for (const online of [true, false]) {
          const at = { width, height, insets, locale, playOnLeft: online, reactions: online };
          const score = scoreWords(locale, at, LONGEST_SCORE);
          const played = [{ turn: [] }, { turn: [], refused: true }, ...LINK_SCENES];
          const asked = EXCHANGES.map((exchange) => ({ turn: [], exchange }));
          for (const who of SEATED)
            for (const [pile, pileFrom] of [[0, "bottom"], [5, "left"], [5, "right"], [13, "right"]] as const)
              for (const { turn, exchange, refused } of (pile === 0 ? [...played, ...asked] : played) as { turn: NoticeContent; exchange?: TableState["exchange"]; refused?: boolean }[]) {
                looked++;
                const table = tableRects({ ...at, state: { seats: { top: who, left: who, right: who }, hand: { cards: 13, onTurn: true, faceDown: false }, pile, pileFrom, refused, exchange, chips: { turn, score } } });
                for (const name of DRAWN_NAMES) if (table.drawn[name]) seen.add(name);
                for (const what of crowded(table)) {
                  const said = `${width}x${height} ${inset} ${locale}${online ? "" : " offline"}, ${who.badge?.kind ?? "seated"} ${who.cards}, pile ${pile} from ${pileFrom}, turn ${refused ? "refused" : (exchange ?? tagOf(turn))}: ${what}`;
                  near.push(said);
                }
              }
        }
  assert.ok(looked > 10_000, `only ${looked} tables`);
  assert.deepEqual(DRAWN_NAMES.filter((name) => !seen.has(name) && !name.endsWith("Watched")), [], "never drawn");
  assert.deepEqual(near.slice(0, 20), [], `${near.length} too near`);
});

test("a table that is watched keeps the seat in the viewer's place clear of the seat over it, its own words and the hand, over the replay's bar too", () => {
  const near: string[] = [];
  const seen = new Set<string>();
  for (const [width, height] of LOOKED_AT)
    for (const dock of [0, transportSize({ width, height, bottom: 0, right: 0 }).h])
      for (const [inset, insets] of Object.entries(INSETS))
        for (const locale of SUPPORTED_LOCALES)
          for (const playOnLeft of [false, true])
            for (const badge of [undefined, ...BADGES])
              for (const cards of [1, 13, 18]) {
                const who = { name: LONGEST_BOT, cards: 13, badge };
                const table = tableRects({
                  width, height: height - dock, insets: dock ? { ...insets, bottom: 0 } : insets, locale, playOnLeft,
                  state: { seats: { top: who, left: who, right: who }, hand: { cards, onTurn: false, faceDown: true }, watched: { name: LONGEST_BOT, badge }, pile: 0, chips: { turn: [] } },
                });
                for (const name of DRAWN_NAMES) if (table.drawn[name]) seen.add(name);
                for (const what of crowded(table).filter((what) => what.includes("Watched"))) near.push(`${width}x${height} ${inset} ${locale}${dock ? " replay" : ""}${playOnLeft ? " left" : ""}, ${badge?.kind ?? "seated"} ${cards}: ${what}`);
              }
  assert.deepEqual(DRAWN_NAMES.filter((name) => name.endsWith("Watched") && !seen.has(name)), [], "never drawn");
  assert.deepEqual(near.slice(0, 20), [], `${near.length} too near`);
});

test("two things too near are said, whichever they are, and the rim and the glass too", () => {
  const box = (x: number, y: number) => ({ x, y, w: 20, h: 20 });
  const table = { rim: { x: 100, y: 60, w: 200, h: 200 }, safe: { x: 0, y: 0, w: 400, h: 300 } };
  assert.deepEqual(crowded({ ...table, drawn: { menuKey: box(4, 4), score: box(30, 4), figureLeft: box(74, 90) } }), []);
  assert.deepEqual(crowded({ ...table, drawn: { menuKey: box(3, 4), score: box(28, 4) } }), ["menuKey is off the edge by 3.0", "menuKey is off score by 5.0"]);
  assert.deepEqual(crowded({ ...table, drawn: { figureLeft: box(75, 90) } }), ["figureLeft is off the rim by 5.0"]);
});

describe("the rules see what they are for", () => {
  const tablet = { width: TABLETS[0].width, height: TABLETS[0].height, insets: INSETS["0/0"], locale: "it" as const };
  const state: TableState = {
    seats: FULL,
    hand: { cards: 13, onTurn: true, faceDown: false },
    pile: 5,
    chips: { turn: [] },
  };
  const solved = () => tableRects({ ...tablet, reactions: true, state });

  test("a clean table is clean, and every rule names rects that exist", () => {
    const t = solved();
    const badged = tableRects({ ...tablet, state: { ...state, seats: badgedSeats(BADGES[0]), chips: { turn: LINK_SCENES[0].turn } } });
    const told = tableRects({ ...tablet, state: { ...state, exchange: "pass" } });
    assert.deepEqual(brokenRules(t), []);
    for (const name of new Set([...TABLE_RULES.inside, ...TABLE_RULES.apart.flat()])) assert.ok(t.rects[name] ?? badged.rects[name] ?? told.rects[name], name);
  });

  test("play on the left swaps PASSA's and GIOCA's rects, and the table still keeps its rules", () => {
    const right = solved();
    const left = tableRects({ ...tablet, state, playOnLeft: true });
    assert.deepEqual([left.rects.passa, left.rects.gioca], [right.rects.gioca, right.rects.passa]);
    assert.ok(left.rects.gioca!.x < left.rects.passa!.x, "GIOCA on the left");
    assert.deepEqual(brokenRules(left), []);
  });

  test("an overlap goes red", () => {
    const t = solved();
    const pile = t.rects.pile!;
    t.rects.hudTurn = { ...pile };
    assert.ok(intersects(t.rects.hudTurn, pile));
    assert.ok(brokenRules(t).includes("hudTurn overlaps pile"));
  });

  test("a rect off the window goes red", () => {
    const t = solved();
    t.rects.passa = { ...t.rects.passa!, x: -10 };
    assert.ok(brokenRules(t).includes("passa leaves the window"));
  });

  test("a hand that bleeds past its crop goes red", () => {
    const [phone] = PHONES;
    const t = tableRects({ ...tablet, width: phone.width, height: phone.height, state });
    assert.deepEqual(brokenRules(t), []);
    const hand = t.rects.hand!;
    t.rects.hand = { ...hand, h: hand.h + 20 };
    assert.ok(brokenRules(t).includes("hand leaves the window"));
  });

  test("touching edges are not an overlap, a sliver is", () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    assert.equal(intersects(a, { x: 10, y: 0, w: 10, h: 10 }), false);
    assert.equal(intersects(a, { x: 9.9, y: 0, w: 10, h: 10 }), true);
  });

  test("a sentence keeps to its room whatever it holds, and an exchange's words that meet it are an overlap", () => {
    const long: NoticeContent = [{ runs: [{ run: "text:onlineGame.backOnline" }] }, { runs: [{ run: "text:onlineGame.backOnline" }] }, { runs: [{ run: "text:onlineGame.backOnline" }] }];
    const t = tableRects({ ...tablet, state: { ...state, pile: 0, exchange: "ask", chips: { turn: long } } });
    assert.deepEqual(brokenRules(t), []);
    assert.deepEqual(t.rects.hudTurn, t.layout.sentence, "a long sentence leaves the room");
    assert.equal(solved().rects.hudTurn, null, "a table with nothing to say draws a plate");
    t.rects.exchange = { ...t.rects.hudTurn!, x: t.rects.hudTurn!.x + t.rects.hudTurn!.w - 1 };
    assert.ok(brokenRules(t).some((m) => m.includes("hudTurn overlaps exchange")), brokenRules(t).join("; "));
  });
});

describe("a seat's mark is drawn whole", () => {
  const cases = VIEWPORTS.flatMap((vp) => SUPPORTED_LOCALES.flatMap((locale) => BADGES.map((badge) => ({ vp, locale, badge }))));
  const solve = (c: (typeof cases)[number]) =>
    tableRects({ ...c.vp, insets: INSETS["0/0"], locale: c.locale, state: { ...DEALT, seats: badgedSeats(c.badge), chips: { turn: [] } } });

  test("under every seat, in every language", () => {
    for (const c of cases)
      for (const name of ["badgeTop", "badgeLeft", "badgeRight"] as const) assert.ok(!solve(c).capped[name] || solve(c).overcount[name]! > 0, `${c.vp.name}, ${c.locale}, ${c.badge.kind}: ${name} is cut`);
  });

  test("a username of thirty letters is cut short of everything beside it", () => {
    for (const c of cases) {
      const long = { cards: 13, name: LONGEST_USERNAME, badge: c.badge };
      const t = tableRects({ ...c.vp, insets: INSETS["0/0"], locale: c.locale, state: { ...DEALT, seats: { top: long, left: long, right: long }, chips: { turn: [] } } });
      assert.deepEqual(brokenRules(t), [], `${c.vp.name}, ${c.locale}, ${c.badge.kind}`);
    }
  });
});
