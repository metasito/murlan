// tests/e2e/helpers/exchangeFrames.ts — the frame reader the exchangeAttribution specs share: who gave what to whom is read off the pile and the seats
// (tests/e2e/fixtures/exchange-legs, "Through the pile"), frame by frame on the virtual clock.
import type { Page } from "@playwright/test";
import { expect } from "../fixtures";
import { installVirtualClock, step, stepUntil } from "./virtualClock";
import { HAND_CARDS, SEAT_LIT } from "./selectors";
import { exchangeSave, resumeOnVirtualClock } from "./offlineSeed";
import type { OfflineSave } from "../../../lib/offlineSave";
import { LEG } from "../../../lib/timeline/exchangeTimeline";
import { Motion } from "../../../lib/tokens";
import { expectNoteFits, NEIGHBOUR_IDS, readPillFacts, type PillFacts } from "./pillNote";

export const X = Motion.exchange;
export const FRAME = 16;
const NO_FACTS: PillFacts = { note: null, pill: null, truncated: false, neighbours: {} };
export const WINDOW = { width: 1280, height: 720 };
export const NAMES = ["Ana", "Luan", "Gent"];
export const TO_WINNER = "exchange-flier-to-winner";
export const TO_LOSER = "exchange-flier-to-loser";
const FLIERS = [TO_WINNER, TO_LOSER, "exchange-joker-0", "exchange-joker-1"];

interface Pt { x: number; y: number }
export interface Frame {
  t: number;
  fliers: Record<string, Pt & { face: boolean }>;
  pile: Pt | null;
  label: (Pt & { text: string }) | null;
  lit: string[];
  ping: string[];
  glow: boolean;
  facts: PillFacts;
  hand: string[];
  dealt: number;
}

export const save = (winner: number, loser: number, holding: string[][]) =>
  exchangeSave({ seats: 3, names: NAMES, winner, loser, cardFromLoser: "2_spades", holding });

/** `botGives`: the winner on move is a bot, and the hold on bots would keep it from giving back. */
export async function open(page: Page, baseURL: string, seed: OfflineSave, botGives = false) {
  await installVirtualClock(page, 1259);
  await resumeOnVirtualClock(page, baseURL, seed, undefined, { holdTurn: !botGives });
}

export const table = (page: Page) =>
  stepUntil(page, () => page.locator('[data-testid="game-table"]').isVisible(), "the table");

/** Room for a deal the table may run before the exchange goes. */
export const SLACK = 3000;

/** React commits on a MessageChannel task after the frame, so the DOM is read after one. */
export async function frame(page: Page): Promise<Frame> {
  await page.evaluate(() => new Promise<void>((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => r();
    c.port2.postMessage(0);
  }));
  const f: Omit<Frame, "facts"> = await page.evaluate(({ fliers, hand, seatLit }) => {
    const seen = (el: Element | null) => {
      let k = el ? 1 : 0;
      for (let n = el; n; n = n.parentElement) k *= Number(getComputedStyle(n).opacity);
      return k;
    };
    const centre = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const out: Record<string, { x: number; y: number; face: boolean }> = {};
    for (const id of fliers) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (el && seen(el) > 0) out[id] = { ...centre(el), face: seen(el.firstElementChild) > 0.5 };
    }
    const pile = document.querySelector('[data-testid="pile-area"]');
    const label = document.querySelector('[data-testid="exchange-pill-note"]');
    const seats = [...document.querySelectorAll('[data-testid="top-seat"], [data-testid^="side-seat-"]')].map((s) => ({
      name: s.querySelector('[data-testid="seat-name"]')?.textContent ?? "",
      lit: s.querySelector('[data-testid="seat-ring"]')?.getAttribute(seatLit) === "true",
      ping: seen(s.querySelector('[data-testid="seat-ring-ping"]')) > 0.05,
    }));
    return {
      t: performance.now(),
      fliers: out,
      pile: pile ? centre(pile) : null,
      label: label && seen(label) > 0 ? { ...centre(label), text: label.textContent ?? "" } : null,
      lit: seats.filter((s) => s.lit).map((s) => s.name),
      ping: seats.filter((s) => s.ping).map((s) => s.name),
      glow: [...document.querySelectorAll('[data-testid="hand-received-highlight"]')].some((el) => seen(el) > 0),
      hand: [...document.querySelectorAll(hand)].map((el) => el.getAttribute("aria-label") ?? ""),
      dealt: document.querySelectorAll('[data-testid="dealt-back"]').length,
    };
  }, { fliers: FLIERS, hand: HAND_CARDS, seatLit: SEAT_LIT });
  /** Only a frame with the note drawn is ever held to where it sits, so only that one pays the second read. */
  return { ...f, facts: f.label ? await page.evaluate(readPillFacts, NEIGHBOUR_IDS) : NO_FACTS };
}

export async function run(page: Page, ms: number, frames: Frame[]) {
  for (let t = 0; t < ms; t += FRAME) {
    await step(page);
    frames.push(await frame(page));
  }
}

/** A press the hand reads as a tap: it measures the press on the clock this spec holds. */
export async function press(page: Page, locator: ReturnType<Page["locator"]>) {
  const box = (await locator.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await step(page, 8 * FRAME);
  await page.mouse.up();
  await step(page);
}

export const near = (a: Pt, b: Pt, pt: number) => Math.hypot(a.x - b.x, a.y - b.y) <= pt;

/** One leg, giver to pile to receiver, checked against the fixture's hooks. */
export function checkLeg(frames: Frame[], leg: { id: string; giver: string; receiver: string; label: string; viewer: string }) {
  const i0 = frames.findIndex((f) => f.fliers[leg.id]);
  expect(i0, `${leg.id} was never drawn`).toBeGreaterThan(0);
  const f0 = frames[i0].t;
  const rest = frames.findIndex((f, i) => i > i0 && f.label?.text === leg.label);
  expect(rest, `the pile's label never read "${leg.label}"`).toBeGreaterThan(i0);
  const landed = frames.findIndex((f, i) => i > rest && !f.fliers[leg.id]);
  expect(landed, `${leg.id} never landed`).toBeGreaterThan(rest);
  expect(Math.abs(frames[rest].t - f0 - LEG.rest), "the rest starts one lift and flight after the first frame").toBeLessThanOrEqual(FRAME);
  expect(Math.abs(frames[landed].t - f0 - LEG.end), "it lands one tuck after the rest").toBeLessThanOrEqual(FRAME);

  for (const f of frames.slice(i0, landed)) {
    const at = f.t - f0;
    const resting = at >= LEG.rest + FRAME && at < LEG.tuck - FRAME;
    const flying = at < LEG.rest - FRAME || at >= LEG.tuck + FRAME;
    if (resting) {
      expect(near(f.fliers[leg.id], f.pile!, 4), `${leg.id} at ${at} ms is off the pile centre`).toBe(true);
      expect(f.fliers[leg.id].face, `${leg.id} at ${at} ms rests face down`).toBe(true);
      expect(f.label?.text, `the pile's label at ${at} ms`).toBe(leg.label);
      expectNoteFits(f.facts, WINDOW, `${leg.id} at ${at} ms`);
    }
    if (flying) expect(f.label, `the pile's label at ${at} ms, outside the rest`).toBeNull();
  }
  const seat = (name: string, f: Frame) => name !== leg.viewer && f.lit.includes(name);
  if (leg.giver !== leg.viewer) {
    expect(seat(leg.giver, frames[i0 - 1]), "the giver lit before its card showed").toBe(false);
    expect(seat(leg.giver, frames[i0]), "the giver is lit from the card's first frame").toBe(true);
    expect(frames.slice(i0, i0 + 3).some((f) => f.ping.includes(leg.giver)), "the giver's ring pings as the card leaves").toBe(true);
  }
  if (leg.receiver !== leg.viewer) {
    expect(seat(leg.receiver, frames[rest - 1]), "the receiver lit before the rest").toBe(false);
    expect(seat(leg.receiver, frames[rest]), "the receiver is lit from the rest frame").toBe(true);
    expect(frames.slice(rest, rest + 3).some((f) => f.ping.includes(leg.receiver)), "the receiver's ring pings at the rest").toBe(true);
  }
  expect(frames[landed].lit.filter((n) => n === leg.giver || n === leg.receiver), "both seats back to normal at the landing").toEqual([]);
  expect(frames.some((f) => f.lit.includes(leg.viewer)), "the viewer has no ring to light").toBe(false);
  return { i0, rest, landed };
}

export function checkGlow(frames: Frame[], landed: number) {
  const on = frames.map((f, i) => (f.glow ? i : -1)).filter((i) => i >= 0);
  expect(on.length, "the received card never glowed").toBeGreaterThan(0);
  expect(Math.abs(frames[on[0]].t - frames[landed].t), "the glow starts at the landing").toBeLessThanOrEqual(2 * FRAME);
  const lasted = frames[on.at(-1)!].t - frames[on[0]].t + FRAME;
  expect(Math.abs(lasted - X.highlight), `the glow lasted ${lasted} ms`).toBeLessThanOrEqual(2 * FRAME);
}
