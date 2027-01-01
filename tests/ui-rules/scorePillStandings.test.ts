import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { matchBoardFor, pillRace, pillRowName, scorePillStandings } from "../../lib/game/scorePill.ts";
import { playerLabel } from "../../lib/game/playerLabel.ts";
import type { TFn } from "../../lib/i18n.ts";

const four = [
  { id: "player_0", name: "Arta" },
  { id: "player_1", name: "Luan" },
  { id: "player_2", name: "Besnik" },
  { id: "player_3", name: "Gent" },
];

describe("scorePillStandings, solo", () => {
  const s = scorePillStandings({
    players: four,
    teams: false,
    scores: { player_0: 8, player_1: 12, player_2: 8, player_3: 3 },
    placementPoints: { player_0: 2, player_1: 3, player_2: 1, player_3: 0 },
    finishingOrder: ["player_1", "player_0", "player_2", "player_3"],
    viewerId: "player_0",
  });

  test("one row per seat, best first, a tie broken by the round just played", () => {
    assert.deepEqual(
      s.rows.map((r) => r.key),
      ["player_1", "player_0", "player_2", "player_3"]
    );
  });

  test("a tie on points shares its place", () => {
    assert.deepEqual(
      s.rows.map((r) => r.place),
      [1, 2, 2, 4]
    );
  });

  test("the viewer's row is marked, and the pill at rest reads it", () => {
    assert.deepEqual(
      s.rows.map((r) => r.mine),
      [false, true, false, false]
    );
    assert.deepEqual(s.mine, { total: 8, place: 2 });
  });

  test("each row carries its total, its last gain and a one-letter disc", () => {
    assert.deepEqual(s.rows[0], {
      key: "player_1",
      name: "Luan",
      initial: "L",
      total: 12,
      gain: 3,
      place: 1,
      mine: false,
      before: 9,
      beforePlace: 1,
      beforePos: 0,
      order: 0,
    });
  });

  test("each row knows where it stood before the round, which the ending re-ranks it from", () => {
    assert.deepEqual(
      s.rows.map((r) => [r.key, r.before, r.beforePos, r.beforePlace]),
      [
        ["player_1", 9, 0, 1],
        ["player_0", 6, 2, 3],
        ["player_2", 7, 1, 2],
        ["player_3", 3, 3, 4],
      ]
    );
  });
});

describe("scorePillStandings, teams", () => {
  const players = [
    { id: "player_0", name: "Arta", team: "A" },
    { id: "player_1", name: "Luan", team: "B" },
    { id: "player_2", name: "Besnik", team: "A" },
    { id: "player_3", name: "Gent", team: "B" },
  ];
  const s = scorePillStandings({
    players,
    teams: true,
    scores: { player_0: 4, player_1: 9, player_2: 3, player_3: 1 },
    placementPoints: { player_0: 3, player_1: 0, player_2: 2, player_3: 1 },
    finishingOrder: ["player_0", "player_2", "player_3", "player_1"],
    viewerId: "player_2",
  });

  test("one row per pair, its partners' points summed", () => {
    assert.deepEqual(
      s.rows.map((r) => [r.key, r.total, r.gain]),
      [
        ["B", 10, 1],
        ["A", 7, 5],
      ]
    );
  });

  test("the viewer's pair is theirs", () => {
    assert.deepEqual(
      s.rows.map((r) => r.mine),
      [false, true]
    );
    assert.deepEqual(s.mine, { total: 7, place: 2 });
  });

  test("a pair's gain counts in at its better partner's finish", () => {
    assert.deepEqual(
      s.rows.map((r) => [r.key, r.order]),
      [
        ["B", 1],
        ["A", 0],
      ]
    );
  });

  test("a pair level on points is ordered by its better partner's finish", () => {
    const level = scorePillStandings({
      players,
      teams: true,
      scores: { player_0: 5, player_1: 5, player_2: 0, player_3: 0 },
      placementPoints: {},
      finishingOrder: ["player_3", "player_0", "player_2", "player_1"],
      viewerId: "player_0",
    });
    assert.deepEqual(
      level.rows.map((r) => [r.key, r.place]),
      [
        ["B", 1],
        ["A", 1],
      ]
    );
  });

  test("the pair that won comes first, ahead of one with more points", () => {
    const won = scorePillStandings({ players, teams: true, scores: { player_1: 9 }, placementPoints: {}, finishingOrder: [], viewerId: "player_0", winners: ["player_0"] });
    assert.deepEqual(won.rows.map((r) => [r.key, r.place]), [["A", 1], ["B", 2]]);
  });
});

test("a seat missing from the finishing order counts its gain in after every seat that finished", () => {
  const s = scorePillStandings({
    players: four,
    teams: false,
    scores: { player_0: 2, player_1: 3 },
    placementPoints: { player_0: 2, player_1: 3 },
    finishingOrder: ["player_1", "player_0"],
    viewerId: "player_0",
  });
  assert.deepEqual(
    s.rows.map((r) => [r.key, r.order]),
    [
      ["player_1", 0],
      ["player_0", 1],
      ["player_2", 2],
      ["player_3", 3],
    ]
  );
});

test("a spectator sees the standings and no row of their own", () => {
  const s = scorePillStandings({ players: four, teams: false, scores: {}, placementPoints: {}, finishingOrder: [], viewerId: undefined });
  assert.equal(s.mine, null);
  assert.equal(s.rows.length, 4);
  assert.ok(s.rows.every((r) => r.place === 1 && r.total === 0 && !r.mine));
});

describe("scorePillStandings, a match won", () => {
  const places = (scores: Record<string, number>, winners: string[]) =>
    scorePillStandings({ players: four, teams: false, scores, placementPoints: {}, finishingOrder: [], viewerId: undefined, winners }).rows.map((r) => [r.key, r.place]);

  test("the winner comes first, ahead of who left with more points and of everyone level", () => {
    assert.deepEqual(places({ player_0: 9, player_1: 4, player_2: 6, player_3: 4 }, ["player_2"]), [["player_2", 1], ["player_0", 2], ["player_1", 3], ["player_3", 3]]);
    assert.deepEqual(places({}, ["player_3"]), [["player_3", 1], ["player_0", 2], ["player_1", 2], ["player_2", 2]]);
  });
});

describe("matchBoardFor", () => {
  const t = ((key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${Object.values(params).join(",")})` : key) as TFn;
  const actions = { onHome: () => {} };
  const solo = scorePillStandings({
    players: four,
    teams: false,
    scores: { player_0: 21, player_1: 12, player_2: 21, player_3: 3 },
    placementPoints: {},
    finishingOrder: [],
    viewerId: "player_0",
  });

  test("a single winner is named, with their total", () => {
    const board = matchBoardFor({ standings: solo, players: four, winners: ["player_0"], actions, rating: 7, t });
    assert.deepEqual(board, {
      winnerKeys: ["player_0"],
      actions,
      winner: { name: playerLabel(true, "Arta", t), mine: true, draw: false, total: 21, rating: 7, finish: undefined },
    });
  });

  test("a draw names every winner and gives no total", () => {
    const board = matchBoardFor({ standings: solo, players: four, winners: ["player_0", "player_2"], actions, t });
    assert.deepEqual(board.winner, { name: `${playerLabel(true, "Arta", t)} · Besnik`, mine: false, draw: true, total: undefined, rating: undefined, finish: undefined });
  });

  test("a loss says where the viewer finished, and of how many", () => {
    const standings = scorePillStandings({
      players: four,
      teams: false,
      scores: { player_0: 12, player_1: 21, player_2: 15, player_3: 3 },
      placementPoints: {},
      finishingOrder: [],
      viewerId: "player_0",
    });
    const board = matchBoardFor({ standings, players: four, winners: ["player_1"], actions, t });
    assert.deepEqual(board.winner.finish, { place: 3, of: 4 });
  });

  test("a draw the viewer is not in is a loss, and one with no winner says nothing of a finish", () => {
    const lost = matchBoardFor({ standings: solo, players: four, winners: ["player_2", "player_1"], actions, t });
    assert.deepEqual(lost.winner.finish, { place: 1, of: 4 });
    const none = matchBoardFor({ standings: solo, players: four, winners: [], actions, t });
    assert.equal(none.winner.finish, undefined);
  });

  test("a watcher, in no seat, is shown the winner and no place of their own", () => {
    const standings = scorePillStandings({ players: four, teams: false, scores: { player_0: 21 }, placementPoints: {}, finishingOrder: [], viewerId: undefined });
    const { winner } = matchBoardFor({ standings, players: four, winners: ["player_0"], actions, t });
    assert.deepEqual([winner.name, winner.mine, winner.finish], ["Arta", false, undefined]);
  });

  test("a teams win is keyed and named by the team", () => {
    const players = [
      { id: "player_0", name: "Arta", team: "A" },
      { id: "player_1", name: "Luan", team: "B" },
      { id: "player_2", name: "Besnik", team: "A" },
      { id: "player_3", name: "Gent", team: "B" },
    ];
    const standings = scorePillStandings({
      players,
      teams: true,
      scores: { player_0: 15, player_1: 4, player_2: 6, player_3: 2 },
      placementPoints: {},
      finishingOrder: [],
      viewerId: "player_1",
    });
    const board = matchBoardFor({ standings, players, winners: ["player_0", "player_2"], actions, t });
    assert.deepEqual(board.winnerKeys, ["A", "A"]);
    assert.deepEqual(board.winner, {
      name: "lobby.team(A)",
      mine: false,
      draw: false,
      total: 21,
      rating: undefined,
      finish: { place: 2, of: 2 },
    });
  });

  test("the board's header and its winner come from the calls the rows use: one name per row, the viewer's too", () => {
    assert.equal(pillRace({ target: 21 }, t), "scorePill.race(21)");
    assert.equal(pillRace({ target: 21, single: true }, t), "result.singleRoundFormat");
    const mine = solo.rows.find((r) => r.mine)!;
    assert.equal(pillRowName(mine, false, t), playerLabel(true, "Arta", t));
    assert.equal(mine.initial, "A");
    const board = matchBoardFor({ standings: solo, players: four, winners: ["player_0"], actions, t });
    assert.equal(board.winner.name, pillRowName(mine, false, t));
    assert.equal(pillRowName({ ...mine, name: "B" }, true, t), "lobby.team(B)");
  });
});

test("a disc's letter is the name's first character as a capital, whatever surrounds it, and nothing for no name", () => {
  const names = ["  ana", "\u00ebmir", "\u{1F0A1}x", " "];
  const { rows } = scorePillStandings({
    players: names.map((name, i) => ({ id: `player_${i}`, name })),
    teams: false,
    scores: {},
    placementPoints: {},
    finishingOrder: [],
    viewerId: undefined,
  });
  assert.deepEqual(rows.map((r) => r.initial), ["A", "\u00cb", "\u{1F0A1}", ""]);
});
