// tests/ui-rules/playShow.test.ts — how far each play's light goes over the table, and that none of it flashes.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ImpactTier } from "../../components/impact.ts";
import { glintRun, LAMP_SIDES, rimAt, RIM_RUN } from "../../components/table/lampLight.ts";
import { SWEEP_MS } from "../../components/table/trick.ts";
import { at, bandEnds, bandLight, calmShow, drawnIn, lampsAt, lampsEased, legsOf, NO_LIGHT, soonAfter, SHOWS, showMs, type Cue, type RimRun, type Show } from "../../components/table/playShow.ts";

const ALL = (Object.entries(SHOWS) as [ImpactTier | Cue, readonly Show[]][]).flatMap(([tier, rows]) => rows.map((show, height) => ({ name: `${tier} ${height}`, show })));
const AlongRim = Array.from({ length: 221 }, (_, i) => (i * RIM_RUN) / 220);
const lightOf = (run: RimRun, by: (typeof LAMP_SIDES)[number], ms: number) => { const legs = legsOf(run.way, by); return AlongRim.map((s) => bandLight(run, legs, s, ms)); };
const over = (run: RimRun, by: (typeof LAMP_SIDES)[number]) => bandEnds(run, legsOf(run.way, by));
const every = (run: RimRun, by: (typeof LAMP_SIDES)[number]) => Array.from({ length: Math.ceil((over(run, by) - run.fromMs) / 16) }, (_, i) => run.fromMs + 16 * i);
const brightest = (lights: readonly number[]) => { const most = AlongRim.filter((_, i) => lights[i] > 0.99 * Math.max(...lights)); return most.reduce((a, b) => a + b, 0) / most.length; };
const MOVING = ["dip", "swell", "own", "pile", "cloth"] as const;

describe("a play's show", () => {
  test("every part of it starts from rest and is back at rest by its end, whatever is thrown", () => {
    for (const { name, show } of ALL) {
      for (const part of MOVING) {
        assert.equal(at(show[part], -show.leadMs), 0, `${name}: ${part} does not start from rest`);
        assert.equal(at(show[part], show.endMs), 0, `${name}: ${part} is left on`);
      }
      const { dip, swell, own } = lampsAt(show, show.endMs, "left", "top");
      assert.deepEqual([dip, swell, ...LAMP_SIDES.map((side) => own[side])], [0, 0, 0, 0, 0, 0], name);
      for (const run of show.rim) assert.ok(run.fromMs + run.runMs + run.staysMs <= show.endMs + 320, `${name}: the rim outlasts it`);
    }
  });

  test("the higher the play, the farther its light goes along the rim", () => {
    const lit = (tier: ImpactTier, height: number) => SHOWS[tier][height].rim.reduce((sum, run) => sum + AlongRim.reduce((all, s) => all + Math.max(...every(run, "left").map((ms) => bandLight(run, legsOf(run.way, "left"), s, ms))), 0), 0);
    const ladder = [lit("single", 0), lit("pair", 0), lit("single", 2), lit("triple", 0), lit("straight", 1), lit("straight", 2), lit("straight", 3), lit("royal_straight", 1)];
    ladder.forEach((v, i) => assert.ok(i === 0 || v > ladder[i - 1], `${ladder.map((x) => x.toFixed(1))}`));
    assert.ok(lit("single", 3) > lit("single", 2) && lit("bomb_on_bomb", 0) > lit("bomb", 0));
  });

  test("a run is one smooth band with a soft head and tail, lit only while it is on its way", () => {
    for (const by of LAMP_SIDES) {
      for (const { name, show } of ALL) for (const run of show.rim) {
        assert.ok([run.fromMs, over(run, by)].every((ms) => lightOf(run, by, ms).every((v) => v < 1e-6)), `${name} from ${by} is lit before or after its way`);
        for (const ms of every(run, by)) {
          const lights = lightOf(run, by, ms);
          const tops = lights.filter((v, i) => v > 0.02 && v > (lights[i - 1] ?? 0) + 1e-6 && v >= (lights[i + 1] ?? 0)).length;
          assert.ok(tops <= legsOf(run.way, by).length, `${name} from ${by} at ${ms} ms: ${tops} beads`);
          lights.forEach((v, i) => assert.ok(Math.abs(v - (lights[i - 1] ?? 0)) <= 0.2, `${name} from ${by} at ${ms} ms: a hard edge at ${AlongRim[i]}`));
        }
      }
    }
    const [hit] = SHOWS.bomb[0].rim;
    const top = rimAt(brightest(lightOf(hit, "left", hit.fromMs + 32)));
    assert.ok(Math.abs(top.x - 288) < 20 && top.y < 20, "a bomb's hit lights the rim over the pile first");
  });

  test("a turn's last five seconds draw the light in one step a second, and no turn else", () => {
    assert.deepEqual([drawnIn(0), drawnIn(6)], [0, 0]);
    const steps = [5, 4, 3, 2, 1].map(drawnIn);
    steps.forEach((v, i) => assert.ok(v > (steps[i - 1] ?? 0) + 0.1 && v <= 1.0001, `${steps}`));
  });

  test("the dark of a bomb is full before it lands and holds, however short its throw", () => {
    const show = SHOWS.bomb[0];
    for (const contact of [200, 480]) {
      assert.equal(at(show.dip, showMs(show, 0, contact)), 0);
      assert.equal(at(show.dip, showMs(show, contact * 0.85, contact)), 1);
      assert.equal(at(show.dip, showMs(show, contact, contact)), 1);
    }
  });

  test("a straight's light sets out with the first of its cards, grows till the last and goes from there", () => {
    const show = SHOWS.straight[1];
    const [first, contact] = [300, 540];
    assert.equal(at(show.pile, showMs(show, first, contact, first)), 0);
    const grown = [360, 420, 480, 540].map((t) => at(show.pile, showMs(show, t, contact, first)));
    grown.forEach((v, i) => assert.ok(v > (grown[i - 1] ?? 0), `${grown}`));
    assert.ok(at(show.pile, 40) < grown[3]);
    assert.ok(ALL.every(({ show }) => !show.rolls || show.leadMs > 0));
  });

  test("a taken trick's light reaches its winner as the cards do, and lights them then", () => {
    const [show] = SHOWS.taken;
    for (const by of LAMP_SIDES) {
      const [run] = show.rim;
      const { from } = glintRun(by, "top");
      const seat = by === "bottom" ? 40 : from;
      const arrives = every(run, by).find((ms) => bandLight(run, legsOf(run.way, by), seat, ms) > 0.1)!;
      assert.ok(arrives > SWEEP_MS - 60 && arrives <= SWEEP_MS + 16, `${by}: ${arrives}`);
      const beyond = AlongRim.filter((at) => by !== "bottom" && by !== "top" && (by === "right" ? at > from + 60 : at < from - 60));
      assert.ok(beyond.every((at) => every(run, by).every((ms) => bandLight(run, legsOf(run.way, by), at, ms) === 0)), `${by}: it runs past them`);
      assert.equal(lampsAt(show, SWEEP_MS - 40, by, null).own[by], 0);
      assert.ok(lampsAt(show, SWEEP_MS + 60, by, null).own[by] > 0.4);
    }
  });

  test("a bomb's lamps come back one after another, and only the next player's stays", () => {
    const lit = (ms: number) => { const { dip, own } = lampsAt(SHOWS.bomb[0], ms, "top", "right"); return (["left", "top", "right"] as const).map((side) => (side === "right" ? 1 - dip : 0) + own[side]); };
    const first = (i: number) => Array.from({ length: 1240 }, (_, ms) => ms).find((ms) => lit(ms)[i] > 0.5)!;
    assert.ok(first(0) < first(1) && first(1) < first(2), `${[first(0), first(1), first(2)]}`);
    assert.deepEqual(lit(1239).map((v) => Math.round(v)), [0, 0, 1]);
    for (let ms = 700; ms < 1240; ms++) assert.ok(lit(ms)[2] > 0.95, `the lamp that stays sinks at ${ms} ms`);
  });

  test("a show cut short sinks away under the next, and two bombs in a second are not both bright", () => {
    const cut = lampsAt(SHOWS.bomb[0], 200, "top", "right");
    const low = (ms: number) => lampsEased(lampsAt(SHOWS.single[0], ms, "right", "right"), cut, ms);
    assert.deepEqual([low(0).dip, low(0).swell], [cut.dip, cut.swell]);
    for (let ms = 0; ms < 200; ms += 16) assert.ok(low(ms).dip - low(ms + 16).dip <= 0.11, `the dark drops at ${ms} ms`);
    assert.deepEqual(low(SHOWS.single[0].endMs), NO_LIGHT);
    assert.deepEqual([soonAfter("bomb", 900), soonAfter("bomb_on_bomb", 1300), soonAfter("single", 10)], [true, false, false]);
  });

  test("nothing brightens more than three times in a second, and a calm show only once, by half, slowly", () => {
    const light = (show: Show, ms: number) => at(show.swell, ms) + at(show.cloth, ms) + at(show.pile, ms) - at(show.dip, ms);
    const rises = (show: Show) => {
      const found: number[] = [];
      let low = light(show, -show.leadMs);
      let high = low;
      for (let ms = -show.leadMs; ms <= show.endMs; ms += 4) {
        const now = light(show, ms);
        if (now < high) { low = Math.min(low === high ? now : low, now); if (high - now > 0.1) { high = now; low = now; } }
        if (now - low > 0.1 && now > high) { if (high === low) found.push(ms); high = now; }
        if (now < low) low = high = now;
      }
      return found;
    };
    for (const { name, show } of ALL) {
      const seen = rises(show);
      for (const from of seen) assert.ok(seen.filter((ms) => ms >= from && ms < from + 1000).length <= 3, `${name}: ${seen}`);
      const calm = calmShow(show);
      assert.ok(rises(calm).length <= 1 && calm.rim.length === 0 && calm.back === null, `${name}, calm: ${rises(calm)}`);
      for (const part of MOVING) {
        const fastest = Math.max(...Array.from({ length: calm.endMs }, (_, ms) => at(calm[part], ms + 16) - at(calm[part], ms)));
        assert.ok(fastest <= 0.07, `${name}, calm: ${part} jumps ${fastest}`);
      }
    }
  });
});
