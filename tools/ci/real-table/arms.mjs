#!/usr/bin/env node
// arms.mjs <arm>: switches one part of the table off in this checkout, for a build that is only measured. `git checkout -- components lib` undoes it.
import { readFileSync, writeFileSync } from "node:fs";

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
    [NATIVE, "if (!sheet) return null;", "return null;"],
    [WEB, 'pointerEvents: "none" }}', 'pointerEvents: "none", display: "none" }}'],
  ],
  rim: [["components/table/rimBand.ts", "export const RIM_STROKES = [{ wide: 22, light: 0.14 }, { wide: 11, light: 0.3 }, { wide: 4.5, light: 0.95 }] as const;", "export const RIM_STROKES: { wide: number; light: number }[] = [];"]],
  lamps: [["components/GameTable.tsx", "<TableLamps rim={layout.rim} places={layout.turnLight} lamps={lamps} on={lightOn} />", "{null}"]],
  shake: [["components/impact.ts", "return reduceMotion || shakeOff ? 0 : strikes[", "return reduceMotion || shakeOff || strikes.length > 0 ? 0 : strikes["]],
  ring: [["components/table/seats.tsx", "{clock.shown && <CountdownRing", "{clock.shown && size < 0 && <CountdownRing"]],
};
const ARMS = {
  now: [],
  ...OFF,
  bare: Object.values(OFF).flat(),
  hidden: [
    [WEB, "return !burstIdle(scene);", 'if (cv) cv.style.visibility = burstIdle(scene) ? "hidden" : "visible";\n    return !burstIdle(scene);'],
    [WEB, 'pointerEvents: "none" }}', 'pointerEvents: "none", visibility: "hidden" }}'],
  ],
  // A fifth of the window's pixels, and on native the burst is drawn in the wrong place.
  small: [
    [NATIVE, "<Canvas style={StyleSheet.absoluteFill}", '<Canvas style={{ position: "absolute", left: "30%", top: "25%", width: "40%", height: "50%" }}'],
    [WEB, "const MAX_DENSITY = 1.5;", "const MAX_DENSITY = 0.67;"],
  ],
};

const arm = process.argv[2];
if (!ARMS[arm]) throw new Error(`arms.mjs: ${arm} is none of ${Object.keys(ARMS).join(", ")}`);
for (const [file, from, to] of [...LANDINGS, ...ARMS[arm]]) {
  const text = readFileSync(file, "utf8");
  if (text.split(from).length !== 2) throw new Error(`arms.mjs: ${file} no longer holds, once, ${from}`);
  writeFileSync(file, text.replace(from, () => to));
}
console.log(`arm: ${arm}`);
