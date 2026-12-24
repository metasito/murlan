// What a landing earns: its tier, the table's dip, the carved suit's light, a bomb's word and the wobble.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  landWobble,
  LAND_WOBBLE_MS,
  comboImpactTier,
  landingTier,
  dipDepth,
  tableDip,
  landingLight,
  bombWordPose,
  type ImpactTier,
} from "../../components/impact.ts";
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
    assert.match(src, /transform: \[\{ scale: w\.scale \}, \{ rotate: `\$\{w\.rot\}deg` \}\]/);
  });
});


describe("what a landing earns", () => {
  const ALL_TIERS: ImpactTier[] = ["ordinary", "straight", "bomb", "roundWon", "matchWon"];

  test("a play's tier reads off the combination that just landed", () => {
    assert.equal(comboImpactTier("bomb"), "bomb");
    assert.equal(comboImpactTier("straight"), "straight");
    assert.equal(comboImpactTier("royal_straight"), "straight");
    assert.equal(comboImpactTier("single"), "ordinary");
    assert.equal(comboImpactTier("pair"), "ordinary");
    assert.equal(comboImpactTier("triple"), "ordinary");
  });

  // The round rung is `GameState.roundOver` (processPlay: "the round is
  // decided"), never a pass's `closedTrick` — that is a trick, closing many times a
  // round (docs/GAME-RULES.md §9). The match rung is a further fact about the
  // same landing (`MatchVerdict.over`), not a second, later event.
  describe("landingTier", () => {
    test("a play that closes nothing lands at its own tier", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: false, matchOver: false, viewerWon: false }), "ordinary");
      assert.equal(landingTier({ comboType: "bomb", roundOver: false, matchOver: false, viewerWon: false }), "bomb");
    });

    test("the round emptying, with the match still open, is the round rung for the viewer who won it", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: true, matchOver: false, viewerWon: true }), "roundWon");
    });

    test("a round the viewer did not win lands at the play's own tier: no shake for lost, neutral or draw (#1469)", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: true, matchOver: false, viewerWon: false }), "ordinary");
      assert.equal(landingTier({ comboType: "bomb", roundOver: true, matchOver: false, viewerWon: false }), "bomb");
    });

    test("the round emptying and the match closing with it is the match rung for the viewer who won the match", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: true, matchOver: true, viewerWon: true }), "matchWon");
    });

    test("a match the viewer lost lands at the play's own tier: no shake (#1423)", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: true, matchOver: true, viewerWon: false }), "ordinary");
      assert.equal(landingTier({ comboType: "bomb", roundOver: true, matchOver: true, viewerWon: false }), "bomb");
    });

    test("matchOver with roundOver false never fires the match rung — a match cannot close on a round still in play", () => {
      assert.equal(landingTier({ comboType: "single", roundOver: false, matchOver: true, viewerWon: true }), "ordinary");
    });

    test("a bomb that also closes the round is only as loud as its loudest rung", () => {
      assert.equal(landingTier({ comboType: "bomb", roundOver: true, matchOver: false, viewerWon: true }), "bomb");
      assert.equal(landingTier({ comboType: "bomb", roundOver: true, matchOver: true, viewerWon: true }), "bomb");
    });
  });

  test("a landing dips the table a little, a bomb over three times as far, and less motion or no shake not at all", () => {
    for (const tier of ALL_TIERS) {
      assert.equal(dipDepth(tier, false, false), tier === "bomb" ? 4 : 1.2, tier);
      assert.ok(Object.is(dipDepth(tier, true, false), 0), `${tier} under reduced motion`);
      assert.ok(Object.is(dipDepth(tier, false, true), 0), `${tier} with the shake off`);
    }
  });

  test("the dip is deepest at contact, swings back through rest and is over when it says", () => {
    assert.equal(tableDip(0, 4), 4);
    const swing = Array.from({ length: Motion.landing.dip }, (_, ms) => tableDip(ms, 4));
    assert.ok(Math.min(...swing) < 0 && Math.min(...swing) > -2, `it rises ${Math.min(...swing)}`);
    assert.ok(Math.abs(swing.at(-1)!) < 0.02, "it stops short of rest");
    assert.equal(tableDip(Motion.landing.dip, 4), 0);
  });

  test("the dip reads the tier off the one landing signal", () => {
    const src = blankComments(readFileSync(path.join(repoRoot, "components", "useTableFeedback.ts"), "utf8"));
    assert.match(src, /useLandingReaction\(landing, \(l\) => \{[\s\S]*?dipDepth\(l\.tier/);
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
  test("a landing breathes: faint, all but still, and gone in half a second", () => {
    assert.deepEqual(landingLight(0, false), { opacity: 0.34, scale: 0.97 });
    for (let ms = 0; ms < Motion.landing.bombLight; ms++) {
      const { opacity, scale } = landingLight(ms, false);
      assert.ok(opacity <= 0.34 && Math.abs(scale - 1) <= 0.031, `${ms} ms: ${opacity}, ${scale}`);
    }
    assert.equal(landingLight(500, false).opacity, 0);
  });

  test("a bomb's grows as it fades, brighter than any other at every instant it is seen", () => {
    let before = 0;
    for (let ms = 0; ms < Motion.landing.bombLight; ms++) {
      const { opacity, scale } = landingLight(ms, true);
      assert.ok(scale > before, `${ms} ms: it shrinks`);
      assert.ok(opacity > landingLight(ms, false).opacity, `${ms} ms: no brighter than a breath`);
      before = scale;
    }
    assert.equal(landingLight(Motion.landing.bombLight, true).opacity, 0);
  });
});

describe("the bomb's word", () => {
  test("it is stamped down, held at its size and gone, and is not there before or after", () => {
    assert.equal(bombWordPose(0, false).opacity, 0);
    assert.equal(bombWordPose(Motion.landing.word.end, false).opacity, 0);
    assert.ok(bombWordPose(60, false).scale > 1.3);
    const held = bombWordPose(800, false);
    assert.equal(held.opacity, 1);
    assert.ok(Math.abs(held.scale - 1) < 0.001);
  });

  test("less motion keeps the word and drops the stamp", () => {
    for (let ms = 0; ms <= Motion.landing.word.end; ms++) assert.equal(bombWordPose(ms, true).scale, 1);
    assert.equal(bombWordPose(800, true).opacity, 1);
  });
});
