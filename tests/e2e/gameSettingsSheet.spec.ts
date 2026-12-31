// tests/e2e/gameSettingsSheet.spec.ts — the rail's settings sheet: opening it
// without trapping the knob that opened it, focus mode's declutter, the
// left-handed swap, and the row list's own scroll floor. None of this is
// visible to a unit test: it is flexbox layout (the swap), a real fade
// transition (focus mode) and a scrollable box measured against its own
// content (the row list) — exactly the class of thing only a rendered page
// answers (docs/agents/checks.md).
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, openSeededGame, seedSave } from "./helpers/offlineSeed";
import { chipName, openApp } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { atRest } from "./helpers/settle";
import { tapPoint } from "./helpers/press";
import { paintedFrames, type EachPaint } from "./helpers/virtualClock";
import { TOUCH_TARGET_MIN } from "../../lib/tokens";

const VIEWPORT = { width: 844, height: 390 };
const RAIL = '[data-testid="control-rail"]';
const VEIL = '[data-testid="settings-veil"]';
const SHEET = '[data-testid="settings-sheet"]';
const ROWS = '[data-testid="settings-rows"]';

/**
 * Everything still in the accessibility tree that is not the sheet or its rail:
 * what a screen reader could reach, and what it would be told without being
 * asked. Named regions would only cover the regions someone remembered to name,
 * and a sixth child of the root would escape in silence; these queries read the
 * tree assistive technology reads, so asking what is left in it answers for
 * every child at once, including ones that do not exist yet.
 *
 * Live regions are in it because a veil that silences the controls and leaves
 * the announcements is still talking over the sheet.
 */
async function reachableBehindVeil(page: Page): Promise<string[]> {
  return page.evaluate(
    (within) =>
      Array.from(document.querySelectorAll('button,[role="button"],[aria-live]'))
        .filter((el) => el.closest("[inert]") === null && el.closest('[aria-hidden="true"]') === null)
        .filter((el) => el.closest(within) === null)
        .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24) ?? "?"),
    `${SHEET},${RAIL}`
  );
}

test.beforeEach(({ page }) => paintedFrames(page));

test.describe("the rail's settings sheet", () => {
  test("opens beside the rail without trapping the knob that opened it", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    const knob = page.getByRole("button", { name: "Impostazioni" });
    await expect(page.locator(SHEET)).toHaveCount(0);

    await knob.click();
    await expect(page.locator(SHEET)).toBeVisible();
    await expect(knob).toHaveAttribute("aria-expanded", "true");

    // The veil is what closes the sheet on an outside tap: over the knob,
    // closing the sheet would take two taps instead of one.
    const knobBox = (await knob.boundingBox())!;
    const veilBox = (await page.locator(VEIL).boundingBox())!;
    expect(veilBox.x, "the veil covers the knob").toBeGreaterThanOrEqual(knobBox.x + knobBox.width - 1);

    // The knob itself — not the veil — is what a player taps to close it
    // again, and it has to still be there to tap.
    await knob.click();
    await expect(page.locator(SHEET)).toHaveCount(0);
    await expect(knob).toHaveAttribute("aria-expanded", "false");

    // Reopen and close through the veil instead, proving that path too.
    await knob.click();
    await expect(page.locator(SHEET)).toBeVisible();
    await page.locator(VEIL).click({ position: { x: veilBox.width - 5, y: 5 } });
    await expect(page.locator(SHEET)).toHaveCount(0);
  });

  // A tap the sheet's entrance passes over between the finger going down and
  // coming up is a tap nothing receives, so the sheet stays open under a
  // player who tapped twice.
  test("the knob answers a second tap while the sheet is still sliding in", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    const knob = page.getByRole("button", { name: "Impostazioni" });
    const box = (await knob.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const entrance = page.evaluate(
      ({ x, y, sheet, veil }) =>
        new Promise<{ covered: string[]; slid: boolean }>((resolve) => {
          const covered: string[] = [];
          let slid = false;
          let since = 0;
          const sample = (t: number) => {
            const el = document.querySelector(sheet);
            if (el) {
              since ||= t;
              if (el.getBoundingClientRect().left < document.querySelector(veil)!.getBoundingClientRect().left - 1) slid = true;
              const hit = document.elementFromPoint(x, y);
              if (hit?.closest('[role="button"][aria-label="Impostazioni"]') == null) {
                covered.push(`${Math.round(t - since)}ms: ${hit?.closest("[data-testid]")?.getAttribute("data-testid")}`);
              }
              if (t - since > 500) {
                resolve({ covered, slid });
                return false;
              }
            }
          };
          (window as unknown as { murlanEachPaint: EachPaint }).murlanEachPaint(sample);
        }),
      { x, y, sheet: SHEET, veil: VEIL }
    );
    await knob.click();
    const { covered, slid } = await entrance;
    expect(slid, "no sampled frame caught the sheet mid-slide, so nothing was checked").toBe(true);
    expect(covered, "the sheet's entrance passes over the knob").toEqual([]);
    await knob.click();
    await expect(page.locator(SHEET)).toHaveCount(0);

    await knob.click();
    await tapPoint(page, x, y);
    await expect(page.locator(SHEET)).toHaveCount(0);
  });

  test("focus mode clears the chips, the names and the counts — the cards and the ring stay", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    const opacityOf = (loc: ReturnType<typeof page.locator>) =>
      loc.evaluate((el) => Number(getComputedStyle(el).opacity));

    const comboChip = page.locator('[data-testid="game-top-bar"]');
    const turnChip = page.locator('[data-testid="game-hud-stack"]');
    const names = page.locator('[data-testid="seat-name"]');
    const counts = page.locator('[data-testid="seat-card-count"]');
    const rings = page.locator('[data-testid="seat-ring"]');
    const backs = page.locator('[data-testid="seat-back"]');

    const namesBefore = await names.count();
    const countsBefore = await counts.count();
    const ringsBefore = await rings.count();
    const backsBefore = await backs.count();
    expect(namesBefore, "no opponent seat rendered a name to begin with").toBeGreaterThan(0);
    expect(countsBefore).toBeGreaterThan(0);
    expect(backsBefore, "no opponent seat rendered any cards to begin with").toBeGreaterThan(0);

    await page.getByRole("button", { name: "Impostazioni" }).click();
    await page.getByRole("switch", { name: "Senza distrazioni" }).click();

    // The two HUD chips fade rather than unmount — the turn countdown living
    // inside one of them must not be torn down by a toggle that is only
    // about decluttering the felt.
    await expect
      .poll(() => opacityOf(comboChip), { message: "the combo chip never faded out" })
      .toBeLessThan(0.05);
    await expect.poll(() => opacityOf(turnChip)).toBeLessThan(0.05);

    expect(await names.count(), "a seat name is still rendered under focus mode").toBe(0);
    expect(await counts.count(), "a seat's card count is still rendered under focus mode").toBe(0);
    expect(await rings.count(), "the seat ring itself must survive focus mode").toBe(ringsBefore);
    expect(await backs.count(), "the cards themselves must survive focus mode").toBe(backsBefore);

    // Turning it back off restores everything it hid.
    await page.getByRole("switch", { name: "Senza distrazioni" }).click();
    await expect.poll(() => opacityOf(comboChip)).toBeGreaterThan(0.95);
    expect(await names.count()).toBe(namesBefore);
    expect(await counts.count()).toBe(countsBefore);
  });

  test("play on the left mirrors PASSA and GIOCA without moving the rail", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    const passa = page.locator('[data-testid="btn-passa"]');
    const gioca = page.locator('[data-testid="btn-gioca"]');
    const railXBefore = (await page.locator(RAIL).boundingBox())!.x;
    const passaXBefore = (await passa.boundingBox())!.x;
    const giocaXBefore = (await gioca.boundingBox())!.x;
    expect(passaXBefore, "PASSA does not start left of GIOCA").toBeLessThan(giocaXBefore);

    await page.getByRole("button", { name: "Impostazioni" }).click();
    await page.getByRole("switch", { name: "Gioca a sinistra" }).click();
    await page.getByRole("button", { name: "Impostazioni" }).click();

    await expect
      .poll(async () => (await gioca.boundingBox())!.x, {
        message: "GIOCA never moved left of PASSA",
      })
      .toBeLessThan((await passa.boundingBox())!.x);
    expect((await page.locator(RAIL).boundingBox())!.x, "the rail moved with the swap").toBe(
      railXBefore
    );
  });

  test("every row shows unscrolled in a roomy window, and the list scrolls cleanly when cramped", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 900, height: 700 });
    await openSeededGame(page, baseURL!, 4);
    await page.getByRole("button", { name: "Impostazioni" }).click();

    const rows = page.locator('[data-testid="settings-rows"]');
    const overflowOf = async () =>
      rows.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));

    const roomy = await overflowOf();
    expect(roomy.scroll, "a row is past the fold").toBeLessThanOrEqual(roomy.client + 1);

    // Exit shrinks the window under it — the row list is the only flexible
    // part of the sheet, so it is the one that gives.
    await page.setViewportSize({ width: 900, height: 200 });
    const cramped = await overflowOf();
    expect(
      cramped.scroll,
      "the list did not overflow at all at a height this small"
    ).toBeGreaterThan(cramped.client + 1);

    // Scrolled to, the last row and the exit button are still reachable —
    // a fixed height that clipped mid-row would leave them unreachable
    // instead.
    await page.getByRole("switch", { name: "Senza distrazioni" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("switch", { name: "Senza distrazioni" })).toBeVisible();
    const clock = page.getByRole("radiogroup", { name: "Tempo per rispondere nelle partite contro i bot" });
    await clock.scrollIntoViewIfNeeded();
    await expect(clock).toBeVisible();

    // And so is the first, which is the end a centred list loses: the rows
    // centre in the room they are given, and centring overflowing content is
    // how the top of a list becomes unreachable.
    await page.getByRole("switch", { name: "Gioca a sinistra" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("switch", { name: "Gioca a sinistra" })).toBeVisible();
    await page.getByRole("button", { name: "Lascia la partita" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: "Lascia la partita" })).toBeVisible();
  });

  test("every row stands whole without scrolling on every phone, clear of both keys at 844 and wider, in every language", async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await seedSave(page, offlineSave({ seats: 4 }), { holdTurn: true });
    const cut: string[] = [];
    for (const [name, L] of Object.entries({ en, it, sq }) as [string, typeof it][]) {
      await openSheet(page, baseURL!, name, L, VIEWPORT);
      for (const [width, height] of [[568, 320], [667, 375], [844, 390], [932, 430], [1180, 820]]) {
        await page.setViewportSize({ width, height });
        await atRest(page, SHEET);
        const list = await page.locator(ROWS).evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
        if (list.scroll > list.client + 1) cut.push(`${name} ${width}: the rows are ${list.scroll} high in ${list.client}`);
        if (width < 844) continue;
        const sheet = (await page.locator(`${SHEET} > div`).first().boundingBox())!;
        for (const key of ["btn-passa-box", "btn-gioca-box"]) {
          const box = (await page.getByTestId(key).boundingBox())!;
          if (sheet.y + sheet.height > box.y && box.x < sheet.x + sheet.width) cut.push(`${name} ${width}: the sheet reaches ${key}`);
        }
      }
    }
    expect(cut).toEqual([]);
  });

  // A rendered rect, because nothing else answers this: the exit's box is padding around a
  // label that both ride `scale`, so a source-level check can read the floor being declared
  // but never what the box comes out at.
  test("the exit button is a real touch target in landscape", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    await page.getByRole("button", { name: "Impostazioni" }).click();
    const exit = page.getByTestId("settings-exit");
    await expect(exit).toBeVisible();
    const box = await exit.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(TOUCH_TARGET_MIN);
  });

  test("leaving from the sheet opens the same exit confirmation as the rail knob used to", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);

    await page.getByRole("button", { name: "Impostazioni" }).click();
    await page.getByRole("button", { name: "Lascia la partita" }).click();

    const dialog = page.locator('[aria-modal="true"]');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("confirm-accept")).toBeVisible();
    await page.getByTestId("confirm-cancel").click();
    await expect(dialog).toHaveCount(0);
    // Cancelling the exit leaves the sheet closed behind it, not reopened.
    await expect(page.locator(SHEET)).toHaveCount(0);
  });
});

/**
 * Where focus lands after `presses` tabs, as `<in|OUT>|<label>`. The sheet is
 * not a Modal, so what counts as "inside" is the sheet plus the rail the knob
 * that opened it stands on — the veil covers everything else.
 */
async function tabTour(page: Page, presses: number): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    seen.push(
      await page.evaluate((within) => {
        const el = document.activeElement;
        if (!el || el === document.body) return "OUT|body";
        const name =
          el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24) ?? el.tagName;
        return `${el.closest(within) ? "in" : "OUT"}|${name}`;
      }, `${SHEET},${RAIL}`)
    );
  }
  return seen;
}

test("the open sheet keeps Tab off the table behind its veil", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(VIEWPORT);
  await openSeededGame(page, baseURL!, 4);

  const knob = page.getByRole("button", { name: "Impostazioni" });
  await knob.click();
  await expect(page.locator(SHEET)).toBeVisible();

  // The table behind is still in the document — a veil covers pixels and
  // nothing else — so the trap is the only thing keeping it out of reach.
  const behind = page.locator('[data-testid="btn-passa"], [data-testid="btn-gioca"]');
  expect(await behind.count(), "the table underneath is still rendered").toBeGreaterThan(0);

  // More presses than the sheet and the rail have controls between them, so
  // the tour wraps: an untrapped order escapes into the hand well before the
  // last one.
  const TOUR = 24;
  const tour = await tabTour(page, TOUR);
  expect(tour.filter((stop) => stop.startsWith("OUT"))).toEqual([]);
  expect(await page.locator(VEIL).evaluate((el) => (el as HTMLElement).tabIndex), "the veil is hidden, so it takes no focus").toBe(-1);
  await expect(page.locator('[role="main"]').locator("visible=true"), "the table is the page's one main landmark").toHaveCount(1);

  // The knob is the sheet's own close control and sits outside its box, so it
  // has to be one of the stops — by keyboard, not only by tap.
  expect(tour, "the knob is not in the tab order").toContain("in|Impostazioni");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  for (let i = 0; (await focused()) !== "Impostazioni"; i++) {
    expect(i, "the knob never took focus").toBeLessThan(TOUR);
    await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Enter");
  await expect(page.locator(SHEET)).toHaveCount(0);
});

/**
 * Tab is not how a screen reader moves. VoiceOver and TalkBack swipe and
 * explore by touch, neither of which the focus trap above can see, so the
 * table has to leave the accessibility tree rather than merely the tab order.
 *
 * Playwright's role queries read the same tree assistive technology does, so
 * a control that is present by testID and absent by role is exactly a control
 * a screen reader cannot reach.
 */
test("the open sheet takes the table out of the accessibility tree", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(VIEWPORT);
  await openSeededGame(page, baseURL!, 4);

  const knob = page.getByRole("button", { name: "Impostazioni" });
  const passByRole = page.getByRole("button", { name: /^Passa/ });
  const passByTestId = page.locator('[data-testid="btn-passa"]');

  // Closed, the table answers to both.
  await expect(passByRole).toHaveCount(1);
  await expect(passByTestId).toHaveCount(1);

  await knob.click();
  await expect(page.locator(SHEET)).toBeVisible();

  // `inert` is not `display: none`: the table keeps rendering behind the veil,
  // and a player who closes the sheet finds it where they left it.
  await expect(passByTestId, "the table stopped rendering behind the veil").toHaveCount(1);
  await expect(
    passByRole,
    "a screen reader can still reach the table through the veil"
  ).toHaveCount(0);

  expect(await reachableBehindVeil(page), "these are reachable behind the veil").toEqual([]);

  // The knob is the sheet's own close control and stands outside its box, so
  // it must survive every one of those.
  await expect(knob, "the knob went inert with the table it sits beside").toHaveCount(1);
  await knob.click();
  await expect(page.locator(SHEET)).toHaveCount(0);

  // Closing gives it all back.
  await expect(passByRole, "the table never came back").toHaveCount(1);
});

test("the turn clock's chips sit whole on one line inside the sheet at every phone size, in en, it and sq", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(4 * 60_000);
  const failures: string[] = [];
  await seedSave(page, offlineSave({ seats: 4 }), { holdTurn: true });
  for (const [name, L] of Object.entries({ en, it, sq }) as [string, typeof it][]) {
    const clocks = [L["settings.turnClockStandard"], L["settings.turnClockRelaxed"], L["settings.turnClockOff"]];
    await openSheet(page, baseURL!, name, L, PHONES[0]);
    for (const phone of PHONES) {
      await page.setViewportSize({ width: phone.width, height: phone.height });
      const where = `${name} ${phone.name}`;
      // Read until the sheet's slide-in has settled at its veil's edge.
      await expect(async () => {
        const problems: string[] = [];
        const veil = (await page.locator(VEIL).boundingBox())!;
        const sheet = (await page.locator(SHEET).boundingBox())!;
        expect(sheet.x, `${where}: the sheet is still sliding`).toBeGreaterThanOrEqual(veil.x - 1);
        expect(sheet.x, `${where}: the sheet is still sliding`).toBeLessThanOrEqual(veil.x + 1);
        const boxes = await clockChipBoxes(page, clocks);
        const list = (await page.locator(ROWS).boundingBox())!;
        for (const b of boxes) {
          if (b.x < sheet.x - 1 || b.x + b.width > sheet.x + sheet.width + 1) problems.push(`${where}: a chip is cut across the sheet`);
          if (b.y < list.y - 1 || b.y + b.height > list.y + list.height + 1) problems.push(`${where}: a chip is cut by the list`);
          if (Math.abs(b.y - boxes[0].y) > 1) problems.push(`${where}: the chips wrap onto a second line`);
        }
        expect(problems).toEqual([]);
      })
        .toPass({ timeout: 10_000 })
        .catch((e: Error) => failures.push(e.message));
    }
  }
  expect(failures, "every phone and locale that failed").toEqual([]);
});

test("the turn clock's chips grow with the sheet's own words from a phone to a desktop window", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await seedSave(page, offlineSave({ seats: 4 }), { holdTurn: true });
  const clocks = [it["settings.turnClockStandard"], it["settings.turnClockRelaxed"], it["settings.turnClockOff"]];
  await openSheet(page, baseURL!, "it", it, { width: 874, height: 402 });
  const against = async (size: { width: number; height: number }) => {
    await page.setViewportSize(size);
    await atRest(page, SHEET);
    const [chip] = await clockChipBoxes(page, clocks);
    const px = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
    const label = await page.getByText(it["settings.turnClock"], { exact: true }).evaluate(px);
    const caption = await page.getByRole("radio", { name: chipName(clocks[0]) }).locator("div").last().evaluate(px);
    return { label, chip: chip.height / label, caption: caption / label };
  };
  const phone = await against({ width: 874, height: 402 });
  const desktop = await against({ width: 1440, height: 900 });
  expect(desktop.label, "the sheet never grew, so nothing was compared").toBeGreaterThan(phone.label * 1.5);
  for (const part of ["chip", "caption"] as const) {
    const share = desktop[part] / phone[part];
    expect(Math.abs(share - 1), `the ${part} against the row's label: ${JSON.stringify({ phone, desktop })}`).toBeLessThan(0.15);
  }
});

test("scrolled to its end, the settings list shows its last row whole under no foot fade, in it and sq", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  const failures: string[] = [];
  await seedSave(page, offlineSave({ seats: 4 }), { holdTurn: true });
  for (const [name, L] of Object.entries({ it, sq }) as [string, typeof it][]) {
    await openSheet(page, baseURL!, name, L, { width: 640, height: 240 });
    // Lower than any phone's browser: every taller window shows the rows whole, and the home screen has no way in here.
    await page.setViewportSize({ width: 640, height: 200 });
    const rows = page.locator(ROWS);
    await rows.waitFor();
    const metrics = () =>
      rows.evaluate(async (el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const before = Math.round(el.scrollTop);
        el.scrollTop = el.scrollHeight;
        const set = Math.round(el.scrollTop);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return `scrollHeight ${el.scrollHeight}, clientHeight ${el.clientHeight}, overflowY ${getComputedStyle(el).overflowY}, scrollTop ${before} -> set ${set} -> two frames later ${Math.round(el.scrollTop)}, topmost at centre ${top?.closest("[data-testid]")?.getAttribute("data-testid")}`;
      });
    // Without this, the fade check below could pass on a list that never needed to scroll.
    const overflow = await rows.evaluate((el) => el.scrollHeight - el.clientHeight);
    if (overflow <= 1) failures.push(`${name}: the list does not overflow, so it cannot scroll (${await metrics()})`);
    await expect(page.getByTestId("settings-rows-fade-top")).toHaveCount(0);
    // The sheet slides in and the list can still grow, so each try aims at where the list is now: a
    // box read mid-slide is left of the sheet, and a wheel there lands on the table.
    await expect(async () => {
      const box = (await rows.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 2000);
      await expect(page.getByTestId("settings-rows-fade")).toHaveCount(0, { timeout: 1000 });
      await expect(page.getByTestId("settings-rows-fade-top")).toHaveCount(1, { timeout: 1000 });
    })
      .toPass({ timeout: 10_000 })
      .catch(async () => failures.push(`${name}: the fade is still drawn at the list's end (${await metrics()})`));
    const last = (await rows.getByRole("radiogroup", { name: L["settings.turnClockA11yLabel"] }).boundingBox())!;
    const list = (await rows.boundingBox())!;
    if (last.y + last.height > list.y + list.height + 1) failures.push(`${name}: the last row is cut by the list (${await metrics()})`);
  }
  expect(failures, "every locale that failed").toEqual([]);
});

/** The seeded table's settings sheet open at `size`, in locale `name`: the home screen first, as modeChipsFit reaches a table. */
async function openSheet(page: Page, baseURL: string, name: string, L: typeof it, size: { width: number; height: number }) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, name]);
  await openApp(page, baseURL);
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.goto(baseURL);
  await page.getByRole("button", { name: L["home.resumeGame"] }).click();
  await page.locator('[data-testid="game-table"]').waitFor();
  await page.getByRole("button", { name: L["gameTable.settingsA11yLabel"] }).click();
  await page.locator(SHEET).waitFor();
}

async function clockChipBoxes(page: Page, clocks: string[]) {
  await page.getByRole("radiogroup").filter({ has: page.getByRole("radio", { name: chipName(clocks[0]) }) }).scrollIntoViewIfNeeded();
  const boxes = [];
  for (const word of clocks) boxes.push((await page.getByRole("radio", { name: chipName(word) }).boundingBox())!);
  return boxes;
}
