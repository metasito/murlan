import { test } from "node:test";
import assert from "node:assert/strict";
import { bearingAt, COVERS, feelingAt, feelingFor, feelingOf, type Feeling } from "../../components/parts/feelingModel.ts";
import { podiumLands } from "../../components/table/roundPodiumModel.ts";
import { MATCH_TAKES, matchEndingOnsets, matchTakes } from "../../lib/timeline/matchEnding.ts";
import { ROUND_STEPS } from "../../lib/timeline/roundEnding.ts";

const FEELINGS: Feeling[] = ["champion", "proud", "content", "shrug", "downcast"];
const during = (feeling: Feeling) => Array.from({ length: feelingFor(feeling) + 1 }, (_, ms) => bearingAt(feeling, ms));

test("the first is proud and the last downcast however many play, and only between them is there a second and a third", () => {
  const all = [2, 3, 4].map((of) => Array.from({ length: of }, (_, order) => feelingOf(order, of)));
  assert.deepEqual(all, [["proud", "downcast"], ["proud", "content", "downcast"], ["proud", "content", "shrug", "downcast"]]);
});

test("each stands upright until it takes them, moves once without a jump and is still from then on", () => {
  for (const feeling of FEELINGS) {
    assert.deepEqual(bearingAt(feeling, -1), { rot: 0, head: 0, body: 0 });
    const way = during(feeling);
    assert.deepEqual(bearingAt(feeling, 60_000), way[way.length - 1]);
    for (let ms = 1; ms < way.length; ms++) {
      assert.ok(Math.abs(way[ms].rot - way[ms - 1].rot) < 0.3, `${feeling} turns at a jump, ${ms} ms in`);
      for (const part of ["head", "body"] as const) assert.ok(Math.abs(way[ms][part] - way[ms - 1][part]) < 0.002, `${feeling}'s ${part} jumps ${ms} ms in`);
    }
  }
});

test("a turned head is always deep enough in its collar to hide where the picture is cut", () => {
  for (const feeling of FEELINGS) for (const { rot, head } of during(feeling)) assert.ok(head >= Math.abs(rot) * COVERS - 1e-9, `${feeling}: ${head} deep at ${rot} degrees`);
});

test("everybody stands still again before the podium goes, and before the match's board has settled", () => {
  for (let order = 0; order < 4; order++) assert.ok(podiumLands(order) + feelingFor(feelingOf(order, 4)) <= ROUND_STEPS.close);
  const { settled } = matchEndingOnsets(4);
  assert.ok(MATCH_TAKES.winner + feelingFor("champion") <= settled);
  for (const beside of [1, 2, 3]) assert.ok(matchTakes(beside - 1) + feelingFor(feelingOf(beside, 4)) <= settled);
});

test("whoever shares a place shares its feeling, and the last place there is is downcast however many stand in it", () => {
  const felt = (places: number[]) => places.map((place) => feelingAt(place, places));
  assert.deepEqual(felt([1, 2, 3, 3]), ["proud", "content", "downcast", "downcast"]);
  assert.deepEqual(felt([1, 2, 2, 2]), ["proud", "downcast", "downcast", "downcast"]);
  assert.deepEqual(felt([1, 2, 2, 4]), ["proud", "content", "content", "downcast"]);
  assert.deepEqual(felt([1, 1]), ["proud", "proud"]);
});
