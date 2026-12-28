// tests/e2e/reorderHand.spec.ts — a player arranges their own hand (#531).
//
// The only tier that can see this. `react-test-renderer` never runs flexbox, so
// nothing in the native suite can say where a card ended up; the arithmetic
// under the gesture is covered by `tests/ui-rules/handOrder.test.ts`, and what is left —
// that a hold picks a card up, that a drag puts it where the finger let go, and
// that a plain tap still only selects — is a property of a laid-out row under a
// real pointer.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, openSeededGame, resumeSaved } from "./helpers/offlineSeed";
import { HAND_CARDS, HAND_ZONE, TABLE } from "./helpers/selectors";
import { PHONE_CPU_RATE } from "./helpers/phones";
import { PAST_HOLD_MS, tapPoint } from "./helpers/press";
import { atRest } from "./helpers/settle";
import { sideBySide } from "./helpers/sideBySide";
import { SETTINGS_KEY } from "../../lib/storageKeys";

const VIEWPORT = { width: 844, height: 390 };
const HAND = `${TABLE} ${HAND_ZONE}`;

interface HandCard {
  label: string;
  x: number;
  y: number;
}

/** The viewer's hand as it is actually laid out, left to right. */
const handRow = (page: Page): Promise<HandCard[]> =>
  page.locator(HAND_CARDS).evaluateAll((cards) =>
    cards
      .flatMap((card) => {
        const label = card.getAttribute("aria-label");
        const box = card.getBoundingClientRect();
        // A card out of the row keeps its place there with no name or no size.
        return label && box.width > 0 ? [{ label, x: box.x + box.width / 2, y: box.y + box.height / 2 }] : [];
      })
      .sort((a, b) => a.x - b.x)
  );

const labels = (row: HandCard[]) => row.map((c) => c.label);

/**
 * Once the row holds `count` cards in one order and no centre has moved more
 * than a pixel between readings. Centres, not `atRest`'s exact boxes: a
 * selected card rises and tilts on `Motion.spring.pickup`, which rings on long
 * after the card has landed, and a held card is out of the row altogether.
 */
async function rowAtRest(page: Page, count: number): Promise<void> {
  let previous: HandCard[] = [];
  let still = 0;
  await expect
    .poll(
      async () => {
        const row = await handRow(page);
        const same =
          row.length === count &&
          previous.length === count &&
          row.every((c, i) => c.label === previous[i].label && Math.abs(c.x - previous[i].x) <= 1 && Math.abs(c.y - previous[i].y) <= 1);
        still = same ? still + 1 : 0;
        previous = row;
        return still >= 2;
      },
      { message: `the hand never came to rest holding ${count} cards`, timeout: 15_000, intervals: [100] }
    )
    .toBe(true);
}

/** Presses at `from`, holds past the threshold, drags to `toX` and lets go. */
async function dragCard(page: Page, row: HandCard[], from: HandCard, toX: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
  // In steps, not in one jump: the drop slot is read from where the finger is,
  // and a single move gives the gesture one sample to decide on.
  await page.mouse.move(toX, from.y, { steps: 16 });
  await rowAtRest(page, row.length - 1);
  await page.mouse.up();
  await rowAtRest(page, row.length);
}

test.describe("arranging your own hand", () => {
  test("a held card lands where the finger let go, and stays there", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 2);
    await page.locator(TABLE).waitFor({ timeout: 30_000 });
    await atRest(page, HAND);

    const before = await handRow(page);
    expect(before.length, "the seeded hand rendered no cards").toBeGreaterThan(4);

    const first = before[0];
    const last = before[before.length - 1];
    await dragCard(page, before, first, last.x + 40);

    const after = await handRow(page);
    expect(
      labels(after),
      `the hand holds different cards than it did: ${labels(after).join(", ")}`
    ).toHaveLength(before.length);
    expect(
      new Set(labels(after)).size,
      "a card appears more than once after the drag"
    ).toBe(before.length);
    expect(
      labels(after)[after.length - 1],
      `dragged ${first.label} to the right-hand end and the hand reads ${labels(after).join(", ")}`
    ).toBe(first.label);

    // …and it is an arrangement, not a one-frame animation: the engine's own
    // order is reapplied on every render, so a card that only appeared to move
    // is back where it started by the next one.
    await page.waitForTimeout(1_000); // fixed wait on purpose: nothing marks the next render, so this watches a window
    expect(labels(await handRow(page))).toEqual(labels(after));
  });

  test("a drag that starts beside the cards selects no words on the table", async ({ page, baseURL }) => {
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);
    await page.locator(TABLE).waitFor({ timeout: 30_000 });
    await atRest(page, HAND);
    const [first] = await handRow(page);
    await page.mouse.move(first.x, 200);
    await page.mouse.down();
    for (const [x, y] of [[VIEWPORT.width - 10, 200], [VIEWPORT.width - 10, VIEWPORT.height - 5], [5, VIEWPORT.height - 5], [5, 5]]) {
      await page.mouse.move(x, y, { steps: 5 });
      expect(await page.evaluate(() => getSelection()?.toString()), `dragged to ${x}, ${y}`).toBe("");
    }
    await page.mouse.up();
  });

  test("a dropped card goes straight from the finger to its new place, on the turn and off it", async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    for (const turn of [0, 1]) {
      const context = await browser.newContext({ viewport: VIEWPORT, locale: "it-IT", baseURL });
      const page = await context.newPage();
      await resumeSaved(page, baseURL!, offlineSave({ seats: 2, turn }), { holdTurn: true });
      await atRest(page, HAND);
      const before = await handRow(page);
      const [card, over] = [before[1], before.at(-2)!];
      await page.mouse.move(card.x, card.y);
      await page.mouse.down();
      await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
      await page.mouse.move(over.x, card.y - 30, { steps: 16 });
      await rowAtRest(page, before.length - 1);
      // The held card and the one in the row go by two names, and it is one view.
      await page.getByTestId(/^hand-held-/).evaluate((card) => {
        const way: { x: number; y: number }[] = ((window as unknown as { __way: unknown }).__way = []);
        const sample = () => {
          const r = card.getBoundingClientRect();
          way.push({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
          requestAnimationFrame(sample);
        };
        sample();
      });
      // On a phone's processor, where a row laid out behind the drop takes frames of its own: on a desktop it takes none.
      await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: PHONE_CPU_RATE });
      await page.mouse.up();
      await rowAtRest(page, before.length);
      const way = await page.evaluate(() => (window as unknown as { __way: { x: number; y: number }[] }).__way);
      const end = way.at(-1)!;
      const off = way.map((p) => Math.hypot(p.x - end.x, p.y - end.y));
      const back = off.flatMap((d, i) => (i > 0 && d > off[i - 1] + 0.5 ? [`frame ${i}: ${off[i - 1].toFixed(1)} then ${d.toFixed(1)} off`] : []));
      expect(off[0], "the card was let go away from its new place").toBeGreaterThan(10);
      expect(labels(await handRow(page)).indexOf(card.label), "it was put down somewhere else").toBeGreaterThan(1);
      expect(back, `turn ${turn}: the card moved away from where it was put`).toEqual([]);
      await context.close();
    }
  });

  test("works when it is not the viewer's turn", async ({ page, baseURL }) => {
    // The point of the feature, in the owner's own words: "even when it's not
    // their turn". Waiting is when a player has time to arrange a hand.
    test.setTimeout(120_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 2, undefined, 1, true);
    await page.locator(TABLE).waitFor({ timeout: 30_000 });
    await atRest(page, HAND);

    const before = await handRow(page);
    expect(before.length, "the seeded hand rendered no cards").toBeGreaterThan(4);
    await dragCard(page, before, before[0], before[before.length - 1].x + 40);

    const after = await handRow(page);
    expect(
      labels(after)[after.length - 1],
      `off turn, dragging ${before[0].label} to the end left the hand as ${labels(after).join(", ")}`
    ).toBe(before[0].label);
  });

  // Picking a card to play is the whole game, so a press that never travels is a tap however long it
  // lasts: a thumb rests on a card past the hold as a matter of course, and a card it cannot put back
  // down again is unplayable. The hold is what a *drag* starts from.
  test("a tap or a still press only chooses a card and puts it back, and Shift with an arrow key moves one with no drag at all", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 2);
    await page.locator(TABLE).waitFor({ timeout: 30_000 });
    await atRest(page, HAND);

    const before = await handRow(page);
    expect(before.length, "the seeded hand rendered no cards").toBeGreaterThan(4);
    // A card is a toggle button rather than a listbox option, so selection
    // reaches the DOM as `aria-pressed` (`a11yState`, lib/a11y.tsx).
    const chosen = page.locator(`${HAND_CARDS}[aria-pressed="true"]`);
    const stillPress = async (label: string) => {
      // Where it sits now — selection lifts the card out of the row.
      const at = (await handRow(page)).find((c) => c.label === label)!;
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.waitForTimeout(PAST_HOLD_MS + 400); // fixed wait on purpose: the press's length is what the app reads
      await page.mouse.up();
      await rowAtRest(page, before.length);
    };

    await tapPoint(page, before[0].x, before[0].y);
    await rowAtRest(page, before.length);
    expect(labels(await handRow(page)), "a tap moved a card").toEqual(labels(before));
    await expect(chosen, "a tap did not select the card it landed on").toHaveCount(1);

    await stillPress(before[2].label);
    expect(labels(await handRow(page)), "a press with no travel rearranged the hand").toEqual(labels(before));
    await expect(chosen, "a press held past the hold selected nothing — the reorder ate the tap").toHaveCount(2);

    await stillPress(before[2].label);
    await expect(chosen, `pressing ${before[2].label} again left it selected`).toHaveCount(1);
    await stillPress(before[0].label);
    await expect(chosen, `pressing ${before[0].label}, chosen by a tap, left it selected`).toHaveCount(0);

    // WCAG 2.5.7's alternative, on the surface where it is the *only* one.
    // `accessibilityActions` is the native half and react-native-web forwards it
    // nowhere, so on web Shift with an arrow key is the whole of it — and a drag with no
    // single-pointer equivalent fails the criterion outright.
    const target = before[0].label;
    await page.locator(`${HAND_CARDS}[aria-label="${target}"]`).focus();
    await page.keyboard.press("Shift+ArrowRight");
    await rowAtRest(page, before.length);
    const after = labels(await handRow(page));
    expect(after.toSorted(), "a card was lost or duplicated").toEqual(labels(before).toSorted());
    expect(after.indexOf(target), `Shift+ArrowRight on ${target} left the hand as ${after.join(", ")}`).toBe(1);
  });

  // Whatever takes the finger away in the middle of a drag, the hand is whole again and can be dragged again.
  test("a drag cut short by the window turning or by a hidden tab loses no card, and the next drag works", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 2);
    await page.locator(TABLE).waitFor({ timeout: 30_000 });
    await atRest(page, HAND);
    const all = labels(await handRow(page)).toSorted();
    for (const [what, interrupt] of [
      ["the window turning", () => page.setViewportSize({ width: 740, height: 360 })],
      [
        "a hidden tab that never hears the release",
        () =>
          page.evaluate(() => {
            for (const type of ["pointerup", "mouseup"]) window.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true, once: true });
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
            document.dispatchEvent(new Event("visibilitychange"));
          }),
      ],
    ] as const) {
      const target = (await handRow(page))[1];
      await page.mouse.move(target.x, target.y);
      await page.mouse.down();
      await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
      await page.mouse.move(target.x + 160, target.y - 20, { steps: 10 });
      await rowAtRest(page, all.length - 1);

      await interrupt();
      await page.mouse.up();
      await page.evaluate(() => {
        Reflect.deleteProperty(document, "visibilityState");
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await rowAtRest(page, all.length);
      const after = await handRow(page);
      expect(labels(after).toSorted(), `${what}: the hand holds other cards than it did`).toEqual(all);
      await dragCard(page, after, after[0], after.at(-1)!.x + 40);
      expect(labels(await handRow(page)).at(-1), `${what}: the hand does not answer a drag any more`).toBe(after[0].label);
    }
  });

  // The gesture counted a touch only inside the row's own box, which the arc and a chosen card stand out of.
  test("a finger lifts a card from any part of it that shows, chosen or not, and the hand stays as wide while one is out, at every size", async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    const lifted = async ({ name, viewport, playOnLeft }: { name: string; viewport: { width: number; height: number }; playOnLeft: boolean }) => {
      const context = await browser.newContext({ viewport, hasTouch: true, locale: "it-IT", reducedMotion: "reduce" });
      try {
        const page = await context.newPage();
        await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ playOnLeft })] as const);
        const cdp = await context.newCDPSession(page);
        const finger = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
          cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
        await openSeededGame(page, baseURL!, 4);
        await page.locator(TABLE).waitFor({ timeout: 30_000 });
        await atRest(page, HAND);
        const held = page.getByTestId("held-shadow");
        const faces = () =>
          page.locator('[data-testid="hand-row"] [data-testid^="hand-card-"] [data-testid="card-box"]').evaluateAll((els) =>
            els.map((el) => el.getBoundingClientRect()).map(({ left, right, top }) => ({ left, right, top })).sort((a, b) => a.left - b.left)
          );
        const count = (await handRow(page)).length;
        const at = [0, Math.floor(count / 2), count - 1];
        const failed: string[] = [];
        for (const chosen of [false, true]) {
          if (chosen) {
            for (const i of at) await tapPoint(page, (await handRow(page))[i].x, (await handRow(page))[i].y);
            await rowAtRest(page, count);
          }
          for (const i of at) {
            const card = (await faces())[i];
            const x = card.left + 14;
            // Where the card itself begins under the finger: a tilted one leaves its box's corner empty.
            const edge = await page.evaluate(([x, top]) => {
              let y = top;
              while (y < window.innerHeight && !document.elementFromPoint(x, y)?.closest('[data-testid^="hand-card-"]')) y += 1;
              return y;
            }, [x, card.top] as const);
            for (const down of [2, 9, 24]) {
              const from = { x, y: edge + down };
              await finger("touchStart", from.x, from.y);
              for (let k = 1; k <= 3; k++) await finger("touchMove", from.x + 3 * k, from.y - 24 * k);
              const up = await held.count().then((n) => n > 0 || held.first().waitFor({ timeout: 1_500 }).then(() => true, () => false));
              if (!up) failed.push(`card ${i}${chosen ? ", chosen" : ""}, ${down} under its top`);
              await finger("touchMove", from.x, from.y);
              await finger("touchEnd");
              await expect(held).toHaveCount(0);
              await rowAtRest(page, count);
            }
          }
        }
        expect(failed, "these did not lift").toEqual([]);

        for (const i of at) await tapPoint(page, (await handRow(page))[i].x, (await handRow(page))[i].y);
        await rowAtRest(page, count);
        const rest = await faces();
        const mid = rest[at[1]];
        await finger("touchStart", mid.left + 14, mid.top + 30);
        await page.waitForTimeout(PAST_HOLD_MS); // fixed wait on purpose: the hold's length is what the app reads
        for (const to of [rest[0].left + 10, viewport.width / 2, rest.at(-1)!.right - 10]) {
          for (let k = 1; k <= 4; k++) await finger("touchMove", mid.left + 14 + ((to - mid.left - 14) * k) / 4, mid.top + 30);
          await expect(held).toHaveCount(1);
          await rowAtRest(page, count - 1);
          const now = await faces();
          expect(now[0].left, "the hand spreads no further left").toBeGreaterThanOrEqual(rest[0].left - 2);
          expect(now.at(-1)!.right, "nor right").toBeLessThanOrEqual(rest.at(-1)!.right + 2);
        }
        await finger("touchEnd");
        await rowAtRest(page, count);
      } catch (cause) {
        throw new Error(`at ${name}`, { cause });
      } finally {
        await context.close();
      }
    };
    await sideBySide(
      [
        { name: "568x320", viewport: { width: 568, height: 320 }, playOnLeft: false },
        { name: "844x390, left-handed", viewport: VIEWPORT, playOnLeft: true },
        { name: "1180x820", viewport: { width: 1180, height: 820 }, playOnLeft: false },
      ].map((size) => () => lifted(size))
    );
  });
});
