#!/usr/bin/env node
// arms.mjs <arm>: switches one part of the table off in this checkout, for a build that is only measured. `git checkout -- components lib` undoes it.
import { readFileSync, writeFileSync } from "node:fs";

const TABLE = "components/GameTable.tsx";
const REAL = "lib/diagnostics/scenarios/realTable.ts";
const NATIVE = "components/table/particleLayer.tsx";
const WEB = "components/table/particleLayer.web.tsx";
const LANDINGS = [
  [REAL, "const ROUNDS = 3;", "const ROUNDS = 6;"],
  [REAL, "const PLAY_MS = 30000;", "const PLAY_MS = 0;"],
  [REAL, "const LANDINGS_ONLY = false;", "const LANDINGS_ONLY = true;"],
];
const OFF = {
  effects: [
    [NATIVE, "return ready ? <Views", "return ready === null ? <Views"],
    [WEB, 'visibility: "hidden" }}', 'visibility: "hidden", display: "none" }}'],
  ],
  rim: [["components/table/rimBand.ts", "export const RIM_STROKES = [{ wide: 22, light: 0.14 }, { wide: 11, light: 0.3 }, { wide: 4.5, light: 0.95 }] as const;", "export const RIM_STROKES: { wide: number; light: number }[] = [];"], ["components/table/rimLights.ts", "if (light === 0) return DARK;", "if (light >= 0) return DARK;"]],
  lamps: [[TABLE, "<TableLamps rim={layout.rim} places={layout.turnLight} lamps={lamps} on={on} />", "{null}"]],
  glows: [
    [TABLE, "<MoodLight rim={layout.rim} places={layout.turnLight} lamps={lamps} lasts={oneLeft} match={callsMatch} on={on} late={show.late} />", "{null}"],
    [TABLE, "<ClothLight rim={layout.rim} pile={anchors.pile} show={show} armed={dropArmed} deal={deal} />", "{null}"],
  ],
  shake: [["components/impact.ts", "return reduceMotion || shakeOff ? 0 : strikes[", "return reduceMotion || shakeOff || strikes.length > 0 ? 0 : strikes["]],
  ring: [["components/table/seats.tsx", "{clock.shown && <CountdownRing", "{clock.shown && size < 0 && <CountdownRing"]],
};
const WORD = "components/table/playWord.tsx";
const ARMS = {
  now: [],
  // TEMPORARY #2528: the last two words alone mounted, as the app shipped it.
  old: [
    [TABLE, "<PlayWord at=", "<PlayWord play={playWordOf(lastPlayedCombination?.type, grade)} at="],
    [WORD, 'import { useEffect } from "react";', 'import { useEffect, useState } from "react";'],
    [WORD, "PlayWord({ at, landing }: { at", "PlayWord({ play, at, landing }: { play: Stamped | null; at"],
    [WORD, "  return WORDS.map(", '  const [words, setWords] = useState<readonly Stamped[]>([play ?? "bomb"]);\n  if (play !== null && play !== words[0]) setWords([play, words[0]]);\n  return words.map('],
    [WORD, "    if (landedWord(landing.value) !== word) return { opacity: 0 };\n", ""],
    [WORD, "return { opacity, transform", "return { opacity: landedWord(landing.value) === word ? opacity : 0, transform"],
  ],
  ...OFF,
  bare: Object.values(OFF).flat(),
  // On the web, the flying cards and the shaking table as pictures the compositor moves, and not drawn anew at each frame.
  lifted: [
    ["components/table/pile.tsx", "...evenly(p.scale - (pressed ? pressAt(t - landsAt) : 0))],\n    };", '...evenly(p.scale - (pressed ? pressAt(t - landsAt) : 0))],\n      willChange: !still && t < spec.end + LAND_WOBBLE_MS ? "transform" : "auto",\n    };'],
    ["components/useTableFeedback.ts", "{ rotate: `${shr}deg` }, ...evenly(ks)] };", '{ rotate: `${shr}deg` }, ...evenly(ks)], willChange: "transform" };'],
  ],
  // On the web, whose burst alone is a canvas: a fifth of its pixels.
  small: [[WEB, "const MAX_DENSITY = 1.5;", "const MAX_DENSITY = 0.67;"]],
};

const arm = process.argv[2];
if (!ARMS[arm]) throw new Error(`arms.mjs: ${arm} is none of ${Object.keys(ARMS).join(", ")}`);
for (const [file, from, to] of [...LANDINGS, ...ARMS[arm]]) {
  const text = readFileSync(file, "utf8");
  if (text.split(from).length !== 2) throw new Error(`arms.mjs: ${file} no longer holds, once, ${from}`);
  writeFileSync(file, text.replace(from, () => to));
}
console.log(`arm: ${arm}`);
