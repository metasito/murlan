import { Platform } from "react-native";
import { registerBenchScenario } from "../bench";
import { diag, setEffectsOff, watchRows, type DiagRow } from "../index";
import { playRound } from "./realTable";

const ROUNDS = 3;
const AFTER_MS = 1000;
const LATE_MS = 25;
const FRAME_MS = 1000 / 60;
const THERMAL = ["cool", "warm", "hot", "very hot"];

/** The effects come twice, so that what two plays of one table differ by is known. */
const TURNS = [
  { said: "Effects on", effects: true, pace: false },
  { said: "Effects off", effects: false, pace: false },
  { said: "Off, screen timed", effects: false, pace: true },
  { said: "Effects on again", effects: true, pace: false },
];

type Sys = Extract<DiagRow, { k: "sys" }>;

/** The second after each landing among `rows`: late is late for 60 a second, on any screen. */
export function landingFigures(rows: readonly DiagRow[]) {
  const frames = rows.flatMap((r) => (r.k === "frame" && Number.isFinite(r.dt) ? [r] : []));
  const landings = rows.flatMap((r) => (r.k === "trigger" && r.name === "flightContact" ? [r.t] : []));
  const after = landings.map((at) => frames.filter((f) => f.t > at && f.t <= at + AFTER_MS).map((f) => f.dt));
  const all = after.flat();
  if (all.length === 0) return null;
  const late = all.filter((dt) => dt > LATE_MS);
  return {
    latePct: (100 * late.length) / all.length,
    longestMs: Math.max(...all),
    waitedMs: late.reduce((sum, dt) => sum + dt - FRAME_MS, 0) / landings.length,
    fps: (1000 * all.length) / all.reduce((sum, dt) => sum + dt, 0),
  };
}

export function phoneLine(first: Sys | undefined, last: Sys | undefined): string {
  const system = `${Platform.OS} ${Platform.Version}`;
  if (!first || !last) return `${system}, heat and power not known`;
  const heat = (s: Sys) => THERMAL[s.thermal] ?? String(s.thermal);
  return `${system}, up to ${last.maxFps} a second. Heat ${heat(first)} before, ${heat(last)} after. Low Power Mode ${first.lowPower || last.lowPower ? "ON" : "off"}.`;
}

registerBenchScenario("effectsOnOff", async (ctx) => {
  const rounds = Number(ctx.params.rounds ?? ROUNDS);
  const lines = ["After a landing|late|longest wait|waited|frames"];
  let rows: DiagRow[] = [];
  let first: Sys | undefined;
  let last: Sys | undefined;
  const unwatch = watchRows((row) => {
    if (row.k === "frame" || row.k === "trigger") rows.push(row);
    if (row.k !== "sys") return;
    first ??= row;
    last = row;
  });
  try {
    // Unread: it pays for the pictures' first drawing.
    await playRound(ctx, 0, true);
    for (const [turn, { said, effects, pace }] of TURNS.entries()) {
      setEffectsOff(!effects);
      ctx.showPace?.(pace);
      rows = [];
      for (let round = 0; round < rounds; round++) await playRound(ctx, 1 + turn * rounds + round, true);
      const of = landingFigures(rows);
      lines.push(of ? `${said}|${of.latePct.toFixed(1)} %|${of.longestMs.toFixed(0)} ms|${of.waitedMs.toFixed(0)} ms|${of.fps.toFixed(0)} /s` : `${said}|none recorded`);
    }
  } finally {
    unwatch();
    setEffectsOff(false);
    ctx.showPace?.(false);
    ctx.frames(false);
    void ctx.armFrames(false);
    await ctx.showTable(null);
  }
  const text = [...lines, phoneLine(first, last)].join("\n");
  diag({ k: "figures", t: performance.now(), text });
  ctx.report?.(text);
});
