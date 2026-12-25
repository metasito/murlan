// tests/e2e/startAnnouncement.spec.ts — the announcement of who opens the
// round holds the table until it has been read, and the lamp points at it
// (#817).
//
// Two of the three claims are only answerable in a browser. Whether a layer
// actually covers a control is a hit-test — `document.elementFromPoint` at the
// button's own centre — and `react-test-renderer` runs no layout, so it has no
// point to test. Where the lamp is pointing is the rig's shared value, read
// from the table's trace.
//
// tests/native/startAnnouncement.test.tsx pins the third claim — that the
// announcement cannot outlive the turn it names.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { setSafeArea } from "./helpers/safeArea";
import { RANK_SLOTS } from "../../lib/game/gameEngine";
import { DESIGN, LIGHT_ABOVE } from "../../components/table/lampRig";

// The design size, so the trace's felt points are the rig's own.
const VIEWPORT = { width: 874, height: 402 };
const NEAREST_PT = 0.5;

/** A round just dealt, opened by the viewer's own seat because it lost the last round. */
const openingSave = () =>
  offlineSave({
    seats: 2,
    holding: [["5_hearts", "K_spades"], ["J_hearts", "Q_diamonds"]],
    state: {
      startReason: { type: "lost_round", playerIdx: 0 },
      // Nothing played yet — the round the `startReason` describes is still at
      // its opening, which is the whole condition for announcing it.
      playedRanks: Array.from({ length: RANK_SLOTS }, () => 0),
    },
  });

/** Whether the gate is what a finger would land on at this control's own centre. */
async function coveredByGate(page: Page, testId: string): Promise<boolean> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`no ${id} on the table`);
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top?.closest('[data-testid="start-reason-gate"]') !== null && top !== null;
  }, testId);
}

type Point = { x: number; y: number };

/** The lamp as the trace's latest frame drew it, in the felt box's own points. */
const tracedLamp = (page: Page): Promise<Point> =>
  page.evaluate(async () => {
    const trace = (window as unknown as { murlanTrace: { start(): void; frames: { lamp?: Point | null }[] } }).murlanTrace;
    trace.start();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const lamp = trace.frames.at(-1)?.lamp;
    if (!lamp) throw new Error("the trace has no lamp");
    return { x: lamp.x, y: lamp.y };
  });

/** Where the lamp hangs for the hand's turn: 7 design points in from the unlifted hand zone per 269 between it and the top seat. */
const lightOverTheHand = (page: Page): Promise<Point> =>
  page.evaluate((design) => {
    const middle = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const hand = middle('[data-testid="hand-zone"]');
    for (let n = document.querySelector('[data-testid="hand-zone"]'); n; n = n.parentElement) {
      const m = new DOMMatrix(getComputedStyle(n).transform);
      hand.x -= m.e;
      hand.y -= m.f;
    }
    const top = middle('[data-testid="top-seat"] [data-testid="seat-ring"]');
    const [sx, sy] = [innerWidth / design.width, innerHeight / design.height];
    return { x: hand.x, y: hand.y - ((7 * Math.hypot((top.x - hand.x) / sx, (top.y - hand.y) / sy)) / 269) * sy };
  }, DESIGN);

/** How far, in design points, the lamp's pool is from the centre of the announcement's words as laid out. */
async function offTheWords(page: Page): Promise<number> {
  const [lamp, words] = await Promise.all([tracedLamp(page), page.getByTestId("notice-whoStarts").boundingBox()]);
  if (!words) throw new Error("the announcement has no words on screen");
  return Math.max(Math.abs(lamp.x - (words.x + words.width / 2)), Math.abs(lamp.y + LIGHT_ABOVE - (words.y + words.height / 2)));
}

/** How far, to the nearest point, the light is from where the table's own hand zone puts it. */
async function offTheHand(page: Page): Promise<number> {
  const [lamp, want] = await Promise.all([tracedLamp(page), lightOverTheHand(page)]);
  return Math.round(Math.max(Math.abs(lamp.x - want.x), Math.abs(lamp.y - want.y)));
}

test("the opening announcement holds the table, and the lamp points at it", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(VIEWPORT);
  await resumeSaved(page, baseURL!, openingSave());

  const gate = page.locator('[data-testid="start-reason-gate"]');
  await expect(gate).toBeVisible({ timeout: 15_000 });

  // Nothing the player could act with is reachable: both the play button and
  // the cards in hand answer to the gate rather than to themselves.
  expect(await coveredByGate(page, "btn-gioca"), "GIOCA is still tappable through the gate").toBe(
    true
  );
  expect(await coveredByGate(page, "card-box"), "a hand card is still tappable through it").toBe(
    true
  );

  // The owner's own remedy: the lamp is swung onto the middle, where the words
  // are, rather than sitting over the seat whose turn it happens to be.
  await expect
    .poll(() => offTheWords(page), { message: "the lamp is not over the announcement's words", timeout: 10_000 })
    .toBeLessThanOrEqual(NEAREST_PT);
  await setSafeArea(page, 62, 21, 62);
  await expect
    .poll(() => offTheWords(page), { message: "under 62/21/62 insets the lamp left the words", timeout: 10_000 })
    .toBeLessThanOrEqual(NEAREST_PT);

  // One tap clears it — and is spent doing exactly that.
  await gate.click();
  await expect(gate).toHaveCount(0, { timeout: 15_000 });
  expect(await coveredByGate(page, "btn-gioca"), "GIOCA is still covered after the gate left").toBe(
    false
  );

  // …and the lamp goes back to the seat on move, which is the viewer's own.
  // The floor for the check above: if the lamp never moved at all, "centred"
  // would have been a fact about this table rather than about the gate.
  await expect
    .poll(() => offTheHand(page), { message: "the lamp did not return to the seat on move", timeout: 10_000 })
    .toBe(0);
});
