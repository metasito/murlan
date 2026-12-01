// tests/e2e/ambientParity.spec.ts — the held ambient tracks look as the continuous ones did (docs/adr/0020): a rested table
// on the virtual clock, captured at fixed times into test-results/ambient-parity/<side>/. Run it on the base commit with
// AMBIENT_PARITY=base, then on the head with AMBIENT_PARITY=head and AMBIENT_PARITY_BASE=<the base directory>; the head run
// compares. Without them it checks that the captures are of a lit, moving table.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { heldTurnTable } from "./helpers/mockupParity";
import { installVirtualClock, stepFrames, stepThen, stepUntil } from "./helpers/virtualClock";
import { rgbaOf, UNLIT_AIR } from "./helpers/tableTrace";
import { STEP_MS } from "./helpers/traceDiff";
import { HAND_CARD_BOXES } from "./helpers/selectors";

const VIEWPORT = { width: 874, height: 402 };
const SEED = 1255;
/** Seconds into rest each capture is taken. */
const TIMES = [0, 2.5, 5, 7.5];
/** The share of felt pixels that may differ by more than `LEVELS`, and the most any may. */
const LEVELS = 3;
const SHARE = 0.001;
const WORST = 8;
/** Points a mote may be off its place in the continuous track. */
const MOTE_PT = 0.5;

interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

/** How a capture differs from another: the share of pixels off by more than `LEVELS` in any channel, and the largest difference. */
function differences(base: Rgba, head: Rgba): { over: number; worst: number } {
  let over = 0;
  let worst = 0;
  for (let i = 0; i < base.data.length; i += 4) {
    const d = Math.max(Math.abs(base.data[i]! - head.data[i]!), Math.abs(base.data[i + 1]! - head.data[i + 1]!), Math.abs(base.data[i + 2]! - head.data[i + 2]!));
    if (d > LEVELS) over++;
    worst = Math.max(worst, d);
  }
  return { over: over / (base.data.length / 4), worst };
}

const within = (d: { over: number; worst: number }) => d.over <= SHARE && d.worst <= WORST;

test.use({ reducedMotion: "no-preference", deviceScaleFactor: 3, viewport: VIEWPORT });

const END = '[data-testid="felt-end-b"]';
const SHOWN = `(() => { const c = document.querySelector('${END}'); return !!c && c.style.visibility === "visible"; })()`;
const MOTES = `[...document.querySelectorAll('[data-testid="air-mote"]')].map((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return { x: m.e, y: m.f, o: Number(getComputedStyle(el).opacity) }; })`;

async function restedTable(page: Page, baseURL: string): Promise<void> {
  await installVirtualClock(page, SEED);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await heldTurnTable(page, baseURL);
  await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the viewer's hand");
  await page.evaluate(() => (window as unknown as { murlanTrace: { start(): void } }).murlanTrace.start());
  const deadline = Date.now() + 120_000;
  while (!(await stepThen<boolean>(page, STEP_MS, SHOWN))) {
    if (Date.now() > deadline) throw new Error("end B never showed");
  }
}

test("the planted difference is caught", () => {
  const flat = { width: 2, height: 2, data: new Uint8Array(16).fill(100) };
  const nudged = { width: 2, height: 2, data: new Uint8Array(16).fill(102) };
  const off = { width: 2, height: 2, data: new Uint8Array(16).fill(100) };
  off.data[0] = 112;
  expect(within(differences(flat, nudged)), "two levels is within").toBe(true);
  expect(within(differences(flat, off)), "twelve levels in one pixel of four is not").toBe(false);
});

test("a rested table captured at fixed times matches the base", async ({ page, baseURL }) => {
  test.setTimeout(10 * 60_000);
  await restedTable(page, baseURL!);
  const side = process.env.AMBIENT_PARITY ?? "local";
  const dir = path.join("test-results", "ambient-parity", side);
  mkdirSync(dir, { recursive: true });
  const base = process.env.AMBIENT_PARITY_BASE;

  const lit: { t: number; motes: { x: number; y: number; o: number }[] }[] = [];
  let at = 0;
  for (const t of TIMES) {
    await stepFrames(page, Math.round(((t - at) * 1000) / STEP_MS));
    at = t;
    const felt = page.getByTestId("table-felt");
    const png = await felt.screenshot({ type: "png", style: UNLIT_AIR });
    writeFileSync(path.join(dir, `t${t}.png`), png);
    const motes = await stepThen<{ x: number; y: number; o: number }[]>(page, null, MOTES);
    lit.push({ t, motes });
    expect(motes.filter((m) => m.o > 0.02).length, `motes lit at ${t} s`).toBeGreaterThan(3);
    if (!base) continue;
    const [was, now] = await Promise.all([rgbaOf(page, readFileSync(path.join(base, `t${t}.png`))), rgbaOf(page, png)]);
    expect(now.width, "the capture's size").toBe(was.width);
    const d = differences(was, now);
    expect(within(d), `at ${t} s ${(d.over * 100).toFixed(3)}% of the felt is off by more than ${LEVELS} levels, the worst by ${d.worst}`).toBe(true);
    const before = (JSON.parse(readFileSync(path.join(base, "motes.json"), "utf8")) as typeof lit).find((l) => l.t === t)!;
    expect(Math.abs(before.motes.filter((m) => m.o > 0.02).length - motes.filter((m) => m.o > 0.02).length), `lit motes at ${t} s`).toBeLessThanOrEqual(1);
    const worst = Math.max(...motes.map((m, i) => (before.motes[i] && Math.abs(before.motes[i]!.x) < 1e6 ? Math.hypot(m.x - before.motes[i]!.x, m.y - before.motes[i]!.y) : 0)));
    expect(worst, `a mote's place at ${t} s`).toBeLessThanOrEqual(MOTE_PT);
  }
  writeFileSync(path.join(dir, "motes.json"), JSON.stringify(lit));
});
