// What a landing earns: its rung, the table's shake, the light and rings, a bomb's word and the wobble.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  landWobble,
  LAND_WOBBLE_MS,
  bombDark,
  playWordPose,
  royalPress,
  waveLight,
  dustOf,
  knockOf,
  grooveLight,
  landingLight,
  landingTier,
  playForce,
  shakeMs,
  tableShake,
  throwHeight,
  type ImpactTier,
  type PlayForce,
} from "../../components/impact.ts";
import type { PlayHeight } from "../../lib/playGrade.ts";
import { LANDING_PULSES } from "../../lib/device/moments.ts";
import type { RunGrade } from "../../lib/playGrade.ts";
import { Motion } from "../../lib/tokens.ts";
import { blankComments, blankCommentsAndStrings } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const readPile = () =>
  blankCommentsAndStrings(readFileSync(path.join(repoRoot, "components", "table", "pile.tsx"), "utf8"));

/** Every call to `callee` in `src`: its span and its top-level arguments. */
function calls(src: string, callee: string): { start: number; end: number; args: string[] }[] {
  const out: { start: number; end: number; args: string[] }[] = [];
  for (const m of src.matchAll(new RegExp(`(?<![\\w$.])${callee}\\(`, "g"))) {
    const open = m.index! + m[0].length - 1;
    const args: string[] = [];
    let depth = 0;
    let from = open + 1;
    for (let i = open; i < src.length; i++) {
      if ("([{".includes(src[i])) depth++;
      else if (",".includes(src[i]) && depth === 1) {
        args.push(src.slice(from, i).replace(/\s+/g, " ").trim());
        from = i + 1;
      } else if (")]}".includes(src[i]) && --depth === 0) {
        args.push(src.slice(from, i).replace(/\s+/g, " ").trim());
        out.push({ start: m.index!, end: i + 1, args: args.filter((a) => a !== "") });
        break;
      }
    }
  }
  return out;
}

const IMPACT_FEEDBACK = [
  "playImpact",
  "shake",
  "burst",
  "setFlinchTier",
  "setFlinchTrigger",
  "celebrateGoingOut",
  "setFlightLanded(true)",
];

/**
 * Each impact-feedback call as `name: delay of the innermost timeout around it`,
 * or `name: no timeout`. `setFlightLanded(true)` outside a timeout is the early
 * end of a flight, not its landing, so only the timed ones are reported.
 */
function impactFeedbackTimers(src: string): string[] {
  const timers = calls(src, "setTimeout");
  const out: string[] = [];
  for (const name of IMPACT_FEEDBACK) {
    const callee = name.replace(/\(.*$/, "");
    for (const call of calls(src, callee)) {
      if (name.includes("(") && `${callee}(${call.args.join(", ")})` !== name) continue;
      const around = timers
        .filter((t) => t.start < call.start && call.end <= t.end)
        .sort((a, b) => b.start - a.start)[0];
      if (!around && name.includes("(")) continue;
      out.push(`${name}: ${around ? around.args.at(-1) : "no timeout"}`);
    }
  }
  return out;
}

/** Every timer — a `setTimeout` or a `withDelay` — whose delay is `FLIGHT_MS` and nothing else. */
const bareFlightTimers = (src: string): string[] => [
  ...calls(src, "setTimeout").map((c) => `setTimeout: ${c.args.at(-1)}`),
  ...calls(src, "withDelay").map((c) => `withDelay: ${c.args[0]}`),
].filter((t) => t.endsWith(": FLIGHT_MS"));


describe("the timer scans", () => {
  test("the call reader takes a timer's delay from the call, never from a comment beside it", () => {
    const planted = blankCommentsAndStrings(
      [
        "// impactDelayMs(reduceMotion) + landingHoldMs(reduceMotion)",
        "settle.value = withDelay(",
        "  impactDelayMs(reduceMotion),",
        "  withSequence(withTiming(1, { duration: 2 }), withSpring(0, cfg, (f) => {})),",
        ");",
      ].join("\n")
    );
    assert.deepEqual(
      calls(planted, "withDelay").map((c) => c.args),
      [["impactDelayMs(reduceMotion)", "withSequence(withTiming(1, { duration: 2 }), withSpring(0, cfg, (f) => {}))"]]
    );
  });
});

describe("a landed combination wobbles for 400 ms, the mockup's landWobble", () => {
  test("at rest before contact and after the wobble, including the whole of reduced motion", () => {
    assert.deepEqual(landWobble(0), { scale: 1, rotate: 0 });
    const end = landWobble(1);
    assert.equal(end.scale, 1);
    assert.equal(Math.abs(end.rotate), 0);
    assert.equal(LAND_WOBBLE_MS, 400);
  });

  test("scale 1 + 0.035·sin(50.8t)·(1−k)³ and rotation 0.6°·sin(40.8t)·(1−k)², t = 0.4k s", () => {
    // k = 0.25: t = 0.1 s, sin(5.08) = −0.933189, sin(4.08) = −0.806618.
    const w = landWobble(0.25);
    assert.ok(Math.abs(w.scale - 0.986221) < 1e-5, `scale ${w.scale}`);
    assert.ok(Math.abs(w.rotate - -0.272233) < 1e-5, `rotate ${w.rotate}`);
    const peak = Math.max(...Array.from({ length: 401 }, (_, i) => landWobble(i / 400).scale));
    assert.ok(peak > 1.02 && peak < 1.035, `peak scale ${peak}`);
  });

  test("pile.tsx draws the flying group at the wobble's scale and rotation, past the tween's end", () => {
    const src = readFileSync(path.join(repoRoot, "components", "table", "pile.tsx"), "utf8");
    assert.ok(src.includes("landWobble(still ? 0 : Math.min(1, Math.max(0, (elapsed - end) / LAND_WOBBLE_MS)))"));
    assert.ok(src.includes("const w = wobbleAt(clock.elapsed.value, spec.end, still);"));
    assert.match(src, /transform: \[\.\.\.evenly\(w\.scale\), \{ rotate: `\$\{w\.rot\}deg` \}\]/);
  });
});


describe("what a landing earns", () => {
  /** From the lightest to the heaviest. */
  const PLAYS: PlayForce[] = ["single", "pair", "triple", "straight", "royal_straight", "bomb", "bomb_on_bomb"];
  const ALL_TIERS: ImpactTier[] = [...PLAYS, "roundWon", "matchWon"];

  test("a play's rung is what it is, and a bomb on a bomb stands one over a bomb", () => {
    for (const type of ["single", "pair", "triple", "straight", "royal_straight", "bomb"] as const) assert.equal(playForce(type), type);
    assert.equal(playForce("bomb", true), "bomb_on_bomb");
    assert.equal(playForce("pair", true), "pair");
  });

  test("each rung falls from no less high, shakes harder, raises more dust and shines brighter than the one under it", () => {
    const push = (tier: ImpactTier) => Math.max(...Array.from({ length: 700 }, (_, ms) => Math.hypot(tableShake(ms, tier).x, tableShake(ms, tier).y)));
    for (let i = 1; i < PLAYS.length; i++) {
      const [under, over] = [PLAYS[i - 1], PLAYS[i]];
      assert.ok(throwHeight(over) >= throwHeight(under), `${over} is thrown lower`);
      assert.ok(push(over) > push(under), `${over} shakes no harder than ${under}`);
      assert.ok(shakeMs(over, false, false) >= shakeMs(under, false, false), `${over} is over sooner`);
      assert.ok(dustOf(over) >= dustOf(under), `${over} raises less dust`);
      assert.ok(landingLight(0, over).opacity > landingLight(0, under).opacity, `${over} is no brighter`);
      assert.ok(knockOf(over) >= knockOf(under), `${over} knocks less`);
    }
  });

  test("a higher card of its kind lands harder in everything, and never as hard as the kind it reaches for", () => {
    const push = (tier: ImpactTier, height: PlayHeight) => Math.max(...Array.from({ length: 700 }, (_, ms) => Math.hypot(tableShake(ms, tier, height).x, tableShake(ms, tier, height).y)));
    const force = (type: PlayForce, height: PlayHeight) => [push(type, height), dustOf(type, height), landingLight(0, type, height).opacity, throwHeight(type, height), shakeMs(type, false, false, height)];
    for (const [type, over, heights] of [["single", "triple", [0, 1, 2, 3]], ["pair", "straight", [0, 1, 2, 3]], ["triple", "royal_straight", [0, 1, 2]], ["straight", "royal_straight", [1, 2, 3]]] as const) {
      const steps = heights.map((h) => force(type, h));
      steps.forEach((step, i) => step.forEach((v, k) => {
        if (i > 0) assert.ok(v >= steps[i - 1][k], `${type} ${heights[i]} is weaker in ${k}`);
        assert.ok(v <= force(over, 0)[k], `${type} ${heights[i]} outdoes ${over} in ${k}`);
      }));
      assert.ok(steps.at(-1)![0] > steps[0][0] && steps.at(-1)![2] > steps[0][2]);
    }
    for (const height of [0, 1, 2, 3] as const) assert.deepEqual(force("bomb", height), force("bomb", 0));
  });

  // The round rung is `GameState.roundOver` (processPlay: "the round is
  // decided"), never a pass's `closedTrick` — that is a trick, closing many times a
  // round (docs/GAME-RULES.md §9). The match rung is a further fact about the
  // same landing (`MatchVerdict.over`), not a second, later event.
  describe("landingTier", () => {
    test("a play that closes nothing lands at its own tier", () => {
      assert.equal(landingTier({ force: "single", roundOver: false, matchOver: false, viewerWon: false }), "single");
      assert.equal(landingTier({ force: "bomb", roundOver: false, matchOver: false, viewerWon: false }), "bomb");
    });

    test("the round emptying, with the match still open, is the round rung for the viewer who won it", () => {
      assert.equal(landingTier({ force: "single", roundOver: true, matchOver: false, viewerWon: true }), "roundWon");
    });

    test("a round the viewer did not win lands at the play's own tier: no shake for lost, neutral or draw (#1469)", () => {
      assert.equal(landingTier({ force: "single", roundOver: true, matchOver: false, viewerWon: false }), "single");
      assert.equal(landingTier({ force: "bomb", roundOver: true, matchOver: false, viewerWon: false }), "bomb");
    });

    test("the round emptying and the match closing with it is the match rung for the viewer who won the match", () => {
      assert.equal(landingTier({ force: "single", roundOver: true, matchOver: true, viewerWon: true }), "matchWon");
    });

    test("a match the viewer lost lands at the play's own tier: no shake (#1423)", () => {
      assert.equal(landingTier({ force: "single", roundOver: true, matchOver: true, viewerWon: false }), "single");
      assert.equal(landingTier({ force: "bomb", roundOver: true, matchOver: true, viewerWon: false }), "bomb");
    });

    test("matchOver with roundOver false never fires the match rung — a match cannot close on a round still in play", () => {
      assert.equal(landingTier({ force: "single", roundOver: false, matchOver: true, viewerWon: true }), "single");
    });

    test("a bomb that also closes the round is only as loud as its loudest rung", () => {
      assert.equal(landingTier({ force: "bomb", roundOver: true, matchOver: false, viewerWon: true }), "bomb");
      assert.equal(landingTier({ force: "bomb", roundOver: true, matchOver: true, viewerWon: true }), "bomb");
    });
  });

  test("a small play is felt for a fifth of a second and a bomb for half, and less motion or no shake not at all", () => {
    assert.equal(shakeMs("single", false, false), 200);
    assert.equal(shakeMs("bomb", false, false), LANDING_PULSES.bomb[2].offsetMs + 500);
    for (const tier of ALL_TIERS) {
      assert.equal(shakeMs(tier, true, false), 0, `${tier} under reduced motion`);
      assert.equal(shakeMs(tier, false, true), 0, `${tier} with the shake off`);
    }
  });

  test("the table is struck hardest at contact, or by a bomb on its boom, swings back through rest and is over when it says", () => {
    for (const tier of ALL_TIERS) {
      const over = shakeMs(tier, false, false);
      const down = Array.from({ length: over }, (_, ms) => tableShake(ms, tier).y);
      assert.equal(Math.max(...down), down[tier.startsWith("bomb") ? LANDING_PULSES.bomb[1].offsetMs : 0], `${tier} is deepest at another moment`);
      assert.ok(Math.min(...down) < 0, `${tier} never comes back up`);
      const last = tableShake(over - 1, tier);
      assert.ok(Math.hypot(last.x, last.y) < 0.02, `${tier} stops short of rest`);
      assert.deepEqual(tableShake(over, tier), { x: 0, y: 0, rot: 0, scale: 1 });
    }
  });

  test("the shake reads the tier off the one landing signal", () => {
    const src = blankComments(readFileSync(path.join(repoRoot, "components", "useTableFeedback.ts"), "utf8"));
    assert.match(src, /useLandingReaction\(landing, \(l\) => \{[\s\S]*?shakeMs\(l\.tier/);
  });

  test("no impact the table feels waits on a timer: each starts at the flight's contact", () => {
    const src = readPile();
    assert.deepEqual(impactFeedbackTimers(src), []);
    assert.deepEqual(bareFlightTimers(src), []);
  });

  test("the impact reader sees feedback fired at the throw, and a landing timed by FLIGHT_MS", () => {
    const planted = blankCommentsAndStrings(
      [
        "playImpact(heavy, dir, n);",
        "impactTimerRef.current = setTimeout(() => {",
        "  shake(tier); burst(tier); setFlinchTier(tier); setFlinchTrigger((t) => t + 1);",
        "  if (x) celebrateGoingOut();",
        "}, impactDelayMs(reduceMotion));",
        "const clearLanding = () => setFlightLanded(true);",
        "setFlightLanded(false);",
        "landTimerRef.current = setTimeout(() => { setFlightLanded(true); }, FLIGHT_MS);",
      ].join("\n")
    );
    assert.deepEqual(impactFeedbackTimers(planted), [
      "playImpact: no timeout",
      "shake: impactDelayMs(reduceMotion)",
      "burst: impactDelayMs(reduceMotion)",
      "setFlinchTier: impactDelayMs(reduceMotion)",
      "setFlinchTrigger: impactDelayMs(reduceMotion)",
      "celebrateGoingOut: impactDelayMs(reduceMotion)",
      "setFlightLanded(true): FLIGHT_MS",
    ]);
    assert.deepEqual(bareFlightTimers(planted), ["setTimeout: FLIGHT_MS"]);
  });
});

describe("the light out of the carved suit", () => {
  test("a landing breathes: all but still, and gone in a third of a second", () => {
    for (let ms = 0; ms < 700; ms++) {
      const { opacity, scale } = landingLight(ms, "pair");
      assert.ok(opacity <= landingLight(0, "pair").opacity && Math.abs(scale - 1) <= 0.031, `${ms} ms: ${opacity}, ${scale}`);
    }
    assert.equal(landingLight(Motion.landing.breath, "pair").opacity, 0);
  });

  test("a bomb and a royal straight press the whole suit down large, the royal straight larger, and let it fade", () => {
    for (const tier of ["bomb", "royal_straight"] as const) {
      let before = { opacity: 1, scale: Infinity };
      for (let ms = 0; ms < Motion.landing.bombLight; ms++) {
        const now = landingLight(ms, tier);
        assert.ok(now.scale <= before.scale && now.scale > 1.3, `${tier}, ${ms} ms: it lifts again`);
        assert.ok(now.opacity <= before.opacity, `${tier}, ${ms} ms: it brightens again`);
        before = now;
      }
      assert.equal(landingLight(Motion.landing.bombLight, tier).opacity, 0);
    }
    assert.ok(landingLight(300, "royal_straight").scale > landingLight(300, "bomb").scale);
  });

test("every landing lights the carved suit's groove, the stronger the play the brighter, and it is out again in half a second", () => {
  const order = ["single", "pair", "triple", "straight", "royal_straight", "bomb"] as const;
  order.forEach((tier, i) => {
    assert.ok(grooveLight(60, tier).opacity >= 0.6, tier);
    if (i > 0) assert.ok(grooveLight(0, tier).opacity > grooveLight(0, order[i - 1]).opacity, tier);
  });
  for (const tier of ["single", "pair"] as const) assert.equal(grooveLight(200, tier).scale, 1, `${tier}'s light runs in the groove itself`);
  assert.equal(grooveLight(Motion.landing.groove, "straight").opacity, 0);
  assert.equal(grooveLight(Motion.landing.bombLight, "bomb").opacity, 0);
});

test("a run lights the groove from the left as its cards land, a longer one brighter, and the bomb brighter than any", () => {
  assert.equal(grooveLight(0, "straight", 1).lit, 0);
  assert.equal(grooveLight(Motion.landing.groove / 2, "straight", 1).lit, 1);
  assert.equal(grooveLight(0, "bomb").lit, 1);
  const lights = [grooveLight(0, "straight", 1), grooveLight(0, "straight", 2), grooveLight(0, "straight", 3), grooveLight(0, "bomb")];
  lights.slice(1).forEach(({ opacity }, i) => assert.ok(opacity > lights[i].opacity, `${i}`));
});

test("the outline runs over the cloth off a run of seven and up and off a grand play, comes back off one of ten, and is gone before the play's word", () => {
  const seen = (tier: ImpactTier, run: RunGrade) => Array.from({ length: Motion.landing.word.end }, (_, ms) => waveLight(ms, tier, run)).filter((w) => w.opacity > 0);
  assert.equal(seen("pair", 0).length + seen("straight", 1).length, 0, "a short run's light stays in its groove");
  const [long, great, bomb] = [seen("straight", 2), seen("straight", 3), seen("bomb", 0)];
  const peak = (of: typeof long) => Math.max(...of.map((w) => w.opacity));
  const reach = (of: typeof long) => Math.max(...of.map((w) => w.scale));
  assert.ok(peak(long) < peak(great) && peak(great) < peak(bomb));
  for (const lights of [long, great, bomb]) assert.ok(reach(lights) > 2.9);
  assert.ok(long.at(-1)!.scale > 2.9, "it runs out at the rim");
  assert.ok(great.at(-1)!.scale < 1.6, "it comes home");
  for (const [tier, run] of [["straight", 2], ["straight", 3], ["bomb", 0], ["royal_straight", 1]] as const) assert.equal(waveLight(Motion.landing.royal, tier, run).opacity, 0);
});

test("a royal straight presses its suit in as large as it is long, longer than a bomb's light stands, and is over with its word", () => {
  assert.ok(royalPress(200, 8).scale > royalPress(200, 5).scale);
  assert.ok(royalPress(Motion.landing.bombLight, 5).opacity > 0);
  assert.equal(royalPress(Motion.landing.royal, 13).opacity, 0);
  assert.ok(Motion.landing.royal <= Motion.landing.word.end);
});
});

describe("a bomb on the cloth", () => {
  test("the cloth darkens while the bomb falls, is darkest at contact and clears after it", () => {
    const contact = 420;
    const dark = Array.from({ length: contact + Motion.landing.dark.clears + 1 }, (_, ms) => bombDark(ms, contact));
    assert.equal(dark[0], 0);
    assert.equal(Math.max(...dark), Motion.landing.dark.peak);
    assert.equal(dark.indexOf(Motion.landing.dark.peak), contact);
    assert.equal(dark.at(-1), 0);
  });
});

describe("a grand play's word", () => {
  test("it is stamped down, held at its size and gone, and is not there before or after", () => {
    assert.equal(playWordPose(0, false).opacity, 0);
    assert.equal(playWordPose(Motion.landing.word.end, false).opacity, 0);
    assert.ok(playWordPose(Motion.landing.word.lead + 10, false).scale > 1.25);
    const held = playWordPose(800, false);
    assert.equal(held.opacity, 1);
    assert.ok(Math.abs(held.scale - 1) < 0.001);
  });

  test("less motion keeps the word and drops the stamp", () => {
    for (let ms = 0; ms <= Motion.landing.word.end; ms++) assert.equal(playWordPose(ms, true).scale, 1);
    assert.equal(playWordPose(800, true).opacity, 1);
  });
});
