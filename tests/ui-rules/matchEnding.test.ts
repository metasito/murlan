import { test } from "node:test";
import assert from "node:assert/strict";
import { dealtAt } from "../../components/table/matchBoardModel.ts";
import { MatchEnding, Motion } from "../../lib/tokens.ts";
import { ROUND_IDLE, roundRowCount, roundRowTotal } from "../../lib/timeline/roundEnding.ts";
import { MATCH_STEPS, matchActions, matchBeside, matchCheer, matchSmile, matchEndingOnsets, matchFrame, matchGain, matchMedal, matchRated, matchRoom, matchRow, matchStamp, matchTitle } from "../../lib/timeline/matchEnding.ts";

const SEATS = [0, 1, 2, 3];
/** The last play is read for this long before anything covers it, and the keys take a press by this. */
const READ_FOR = 500;
const LIVE_BY = 1200;

test("the last play is read for half a second before the room closes, and the keys take a press within 1.2 s", () => {
  for (const rows of [2, 3, 4]) {
    const { room, landed, live, settled } = matchEndingOnsets(rows);
    assert.ok(room >= READ_FOR && matchRoom(READ_FOR) === 0, `the room closes at ${room}`);
    assert.ok(room < landed && landed < live && live <= LIVE_BY && live <= settled, JSON.stringify({ room, landed, live, settled }));
    assert.equal(matchActions(live), 1);
    assert.ok(matchActions(live - 1) < 1);
  }
});

test("the camera has looked up into the room before anything in it is written or dealt in full", () => {
  assert.equal(matchRoom(MatchEnding.room + MatchEnding.roomFor), 1);
  assert.ok(matchEndingOnsets(4).landed >= MatchEnding.room + MatchEnding.roomFor - 16);
  assert.ok(MatchEnding.stamp >= matchEndingOnsets(4).landed);
  assert.ok(MatchEnding.smile < MatchEnding.stamp && !matchSmile(MatchEnding.smile - 1) && matchSmile(matchEndingOnsets(4).landed), "the winner smiles before a word is said");
  assert.ok(MatchEnding.row > MatchEnding.stamp && MatchEnding.row === MatchEnding.actions, "the list and the keys come together, after the word");
  assert.ok(matchRoom(MatchEnding.row) > 0.6, "the first row is dealt onto the bare table");
});

test("the winner's frame drops for 450 ms, goes a little past its place and settles on it", () => {
  assert.equal(matchFrame(MatchEnding.frame), 0);
  const { landed } = matchEndingOnsets(4);
  assert.equal(landed - MatchEnding.frame, 450);
  const most = Math.max(...Array.from({ length: 451 }, (_, ms) => matchFrame(MatchEnding.frame + ms)));
  assert.ok(most > 1.02 && most < 1.12, `the frame reaches ${most}`);
  assert.ok(Math.abs(matchFrame(landed) - 1) < 1e-9);
});

test("the rows are dealt one after another, from the last place up and the viewer's own at the end", () => {
  const at = MatchEnding.row + 120;
  const dealt = SEATS.map((i) => matchRow(at, i));
  assert.deepEqual([...dealt].sort((a, b) => b - a), dealt);
  assert.ok(dealt[0] > dealt[3]);
  const rows = (own: number) => SEATS.map((i) => ({ mine: i === own }));
  assert.deepEqual([-1, 0, 1, 3].map((own) => dealtAt(rows(own))), [[3, 2, 1, 0], [3, 2, 1, 0], [2, 3, 1, 0], [2, 1, 0, 3]]);
});

test("the points count in one player after another, and each stands at its total once the board has settled", () => {
  const { settled } = matchEndingOnsets(4);
  const during = SEATS.map((order) => roundRowCount(MatchEnding.gain + 200, order, MATCH_STEPS));
  assert.ok(during.every((k, i) => i === 0 || k < during[i - 1]));
  for (const order of SEATS) assert.equal(roundRowTotal(settled, { before: 9, total: 12, order }, MATCH_STEPS), 12);
});

test("the winner hops once, after the frame has landed and the words are down, and stands again when the board settles", () => {
  const { landed, settled } = matchEndingOnsets(4);
  assert.ok(matchStamp(landed) <= 0 && matchStamp(MatchEnding.cheer) > 120);
  assert.equal(matchCheer(MatchEnding.cheer), 0);
  assert.equal(matchCheer(settled), 1);
});

test("the gold medal is pressed on after the frame has landed, and the viewer who lost is beside it, by the time the board settles", () => {
  const { landed, settled } = matchEndingOnsets(4);
  assert.ok(MatchEnding.medal > landed && matchMedal(settled) >= 300, `${matchMedal(settled)} ms of the medal's stamp`);
  assert.equal(matchMedal(MatchEnding.counted), Motion.landing.word.stamp, "the medal is down as the last point is counted");
  assert.equal(matchRated(MatchEnding.counted), 1);
  assert.ok(SEATS.every((order) => roundRowCount(MatchEnding.counted, order, MATCH_STEPS) === 1));
  assert.equal(matchBeside(MatchEnding.beside), 0);
  assert.equal(matchBeside(settled), 1);
  assert.equal(matchGain(settled, 3), 1);
});

test("with no ending running there is no room, no frame, no word and nothing to press", () => {
  for (const at of [matchRoom, matchFrame, matchTitle, matchActions]) assert.equal(at(ROUND_IDLE), 0);
  assert.equal(matchRow(ROUND_IDLE, 0), 0);
});
