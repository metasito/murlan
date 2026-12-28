import { Platform } from "react-native";
import Constants from "expo-constants";
import { registerBenchScenario, type BenchContext } from "../bench";
import { diag, setEffectsOff, watchRows, type DiagRow } from "../index";
import { heatLine, landingFigures, latePct, NOT_TOLD, rowsOf, shownGaps, stretchFigures, threadFigures } from "../phoneFigures";
import { probe } from "../probe";
import { playHands, playRound } from "./realTable";

/** Everything a phone tells, on for a whole half; `bare` turns run under the frame clock alone, and tell what the rest costs. */
type Turn = { half: "on" | "off"; kind: "full" | "paced" | "bare"; rounds: number };

/** Each half goes first once, so heat favours neither. */
const TURNS: readonly Turn[] = [
  { half: "on", kind: "full", rounds: 1 },
  { half: "off", kind: "full", rounds: 1 },
  { half: "off", kind: "full", rounds: 1 },
  { half: "on", kind: "full", rounds: 1 },
  { half: "on", kind: "paced", rounds: 2 },
  { half: "off", kind: "paced", rounds: 2 },
  { half: "on", kind: "bare", rounds: 2 },
];
const HEAP_MS = 1000;

type Span = { from: number; to: number };
type Figure = number | null | undefined;

const hermes = (globalThis as { HermesInternal?: { getInstrumentedStats?(): Record<string, unknown> } }).HermesInternal;

function sampleHeap(): void {
  const stats = hermes?.getInstrumentedStats?.();
  if (typeof stats?.js_allocatedBytes !== "number") return;
  diag({ k: "jsHeap", t: performance.now(), mb: stats.js_allocatedBytes / 1048576, stats: Object.fromEntries(Object.entries(stats).filter(([, v]) => typeof v === "number")) as Record<string, number> });
}

/** A figure in one cell, and what stands there where the phone gave none. */
const cell = (value: Figure, unit: string, digits = 0): string => (value === null || value === undefined ? NOT_TOLD : `${value.toFixed(digits)} ${unit}`);

function summarise(rows: readonly DiagRow[], played: readonly (Turn & Span)[], phone: string): string {
  const spans = (kind: Turn["kind"], half: Turn["half"]) => played.filter((p) => p.kind === kind && p.half === half);
  const within = (of: readonly Span[]) => rows.filter((r) => of.some(({ from, to }) => r.t >= from && r.t <= to));
  const halves = ["on", "off"] as const;
  const landings = halves.map((half) => landingFigures(within(spans("full", half))));
  const whole = halves.map((half) => stretchFigures(rows, spans("full", half)));
  const screen = halves.map((half) => latePct(shownGaps(rows, spans("paced", half))));

  for (const half of halves) {
    const own = spans("full", half);
    diag({ k: "stretch", t: performance.now(), half, moment: "all", of: stretchFigures(rows, own), threads: threadFigures(rows, own) });
    const open = new Map<string, number>();
    const moments = new Map<string, Span[]>();
    for (const row of rowsOf(within(own), "moment")) {
      const key = `${row.name} ${row.round}`;
      if (row.phase === "start") open.set(key, row.t);
      else moments.set(row.name, [...(moments.get(row.name) ?? []), { from: open.get(key) ?? row.t, to: row.t }]);
    }
    for (const [moment, of] of moments) diag({ k: "stretch", t: performance.now(), half, moment, of: stretchFigures(rows, of), threads: threadFigures(rows, of) });
  }

  const line = (said: string, values: readonly Figure[], unit: string, digits?: number) => [said, ...values.map((v) => cell(v, unit, digits))].join("|");
  const bare = landingFigures(within(spans("bare", "on")));
  return [
    "|effects on|effects off",
    line("Late frames after a landing", landings.map((l) => l?.latePct), "%", 1),
    line("Longest wait after a landing", landings.map((l) => l?.longestMs), "ms"),
    line("Waited after each landing", landings.map((l) => l?.waitedMs), "ms"),
    line("Frames a second", landings.map((l) => l?.fps), "/s"),
    line("Late on the screen itself", screen, "%", 1),
    line("Waiting for the screen", whole.map((w) => w.drawableWaitMsPerS), "ms/s"),
    line("Processor, of one core", whole.map((w) => w.cpuPct), "%"),
    line("Graphics chip", whole.map((w) => w.gpuMsPerS), "ms/s"),
    line("Energy of the processor", whole.map((w) => w.energyMw ?? w.taskEnergyMw), "mW"),
    line("Most memory", whole.map((w) => w.footprintMb), "MB"),
    `Without the measuring, effects on: ${cell(bare?.latePct, "% late", 1)}, longest ${cell(bare?.longestMs, "ms")}.`,
    phone,
    heatLine(rowsOf(rows, "sys")),
  ].join("\n");
}

async function phoneLine(): Promise<string> {
  const build = String((Constants.expoConfig?.extra as { benchBuild?: unknown } | undefined)?.benchBuild ?? "unknown");
  const phone = await probe.phone();
  diag({ k: "phone", t: performance.now(), build, of: phone });
  return `${phone?.model ?? "Phone model unknown"}, ${Platform.OS} ${phone?.system ?? Platform.Version}, build ${build.slice(0, 9)}`;
}

async function playTurn(ctx: BenchContext, turn: Turn, round: number): Promise<Turn & Span> {
  setEffectsOff(turn.half === "off");
  ctx.showPace?.(turn.kind === "paced");
  const metered = turn.kind !== "bare";
  if (metered) await probe.startMeter();
  const heap = metered ? setInterval(sampleHeap, HEAP_MS) : undefined;
  try {
    const from = performance.now();
    for (let i = 0; i < turn.rounds; i++) {
      await playRound(ctx, round + i, turn.kind !== "full");
      if (turn.kind === "full") await playHands(ctx, round + i);
    }
    return { ...turn, from, to: performance.now() };
  } finally {
    clearInterval(heap);
    if (metered) await probe.stopMeter();
    probe.drain();
  }
}

registerBenchScenario("effectsOnOff", async (ctx) => {
  const turns = ctx.params.turns === undefined ? TURNS : TURNS.slice(0, Number(ctx.params.turns));
  const rows: DiagRow[] = [];
  const unwatch = watchRows((row) => rows.push(row));
  let text: string;
  try {
    const phone = await phoneLine();
    // Of it only the counted layers are kept: it pays for the pictures' first drawing.
    await playRound(ctx, 0, true, async (moment) => {
      const of = await probe.census();
      if (of) diag({ k: "census", t: performance.now(), moment, of });
    });
    rows.splice(0, rows.length, ...rows.filter((row) => row.k === "phone" || row.k === "census"));
    const played: (Turn & Span)[] = [];
    let round = 1;
    for (const turn of turns) {
      played.push(await playTurn(ctx, turn, round));
      diag({ k: "turn", t: performance.now(), ...played[played.length - 1] });
      round += turn.rounds;
    }
    text = summarise(rows, played, phone);
  } finally {
    unwatch();
    setEffectsOff(false);
    ctx.showPace?.(false);
    ctx.frames(false);
    void ctx.armFrames(false);
    await ctx.showTable(null);
  }
  diag({ k: "figures", t: performance.now(), text });
  await probe.saveReport([{ k: "figures", text }, ...rows].map((row) => JSON.stringify(row)).join("\n")).catch((e: unknown) => diag({ k: "crash", t: performance.now(), message: `the report was not saved: ${String(e)}` }));
  ctx.report?.(text);
});
