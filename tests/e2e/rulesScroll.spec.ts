// tests/e2e/rulesScroll.spec.ts — the questions of /rules are taller than a
// phone and say so, its two views of cards never scroll, and nothing on any of
// the three runs off the side of the window (#587).
//
// Only a browser can answer either. react-test-renderer never runs flexbox, so
// a native test cannot say how wide anything ended up — and width is the whole
// question here: React Native defaults `flexShrink` to 0, so a row wider than
// its parent overflows rather than shrinking, and the audit measured /rules
// reaching x=612 in a 390px window (tests/e2e/57-polish-audit/content.txt).
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";
import { it } from "../../locales/it";

/** The ticket's own list — real devices. */
const VIEWPORTS = [
  { name: "phone landscape", width: 844, height: 390 },
];

const VIEWS = ["rules.viewValues", "rules.viewCombos", "rules.viewQuestions"] as const;
const show = (page: Page, view: (typeof VIEWS)[number]) => page.getByRole("tab", { name: it[view], exact: true }).click();

for (const vp of VIEWPORTS) {
  test(`/rules stays inside ${vp.name} and says it continues`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openApp(page, baseURL!);
    await page.goto(`${baseURL}/rules`);
    await expect(page.getByRole("heading", { name: it["rules.headerTitle"], exact: true })).toBeVisible();

    // Every element's right edge against the window's. Elements inside a
    // horizontal scroller are exempt by construction — they are meant to be
    // out of view and reachable — so the question is only ever asked of things
    // no scroller is carrying.
    for (const view of VIEWS) {
      await show(page, view);
      const overflowing = await page.evaluate(() => {
        const scrollers = [...document.querySelectorAll<HTMLElement>("*")].filter(
          (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible",
        );
        const inScroller = (el: Element) => scrollers.some((s) => s !== el && s.contains(el));

        return [...document.querySelectorAll<HTMLElement>("*")]
          .filter((el) => !inScroller(el))
          .map((el) => ({
            right: el.getBoundingClientRect().right,
            tag: el.tagName.toLowerCase(),
            text: (el.textContent ?? "").trim().slice(0, 40),
          }))
          .filter((n) => n.right > window.innerWidth + 1);
      });

      expect(
        overflowing,
        `nothing on ${it[view]} may reach past ${vp.width}px; a row that needs the room scrolls in a container that says so`,
      ).toEqual([]);
    }

    // Asserting the hint is *present* rather than merely rendered: it is mounted
    // only once both heights are measured, so a hint that never appears is the
    // regression.
    //
    // Measured on the scroll containers, not the document: react-native-web
    // scrolls an inner div inside a fixed-height root, so
    // `documentElement.scrollHeight` is exactly the window height at every
    // viewport and an assertion against it can never fail.
    const scrollers = () =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("*")]
          .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
          .map((el) => ({ scrollH: el.scrollHeight, clientH: el.clientHeight })),
      );
    const overflow = await scrollers();
    if (vp.height < 900) expect(overflow.length, `the questions should scroll at ${vp.name}, or the hint is not owed and this test is checking nothing`).toBeGreaterThan(0);
    await expect(page.getByTestId("menu-more-below")).toHaveCount(overflow.length);

    for (const view of ["rules.viewValues", "rules.viewCombos"] as const) {
      await show(page, view);
      await expect(page.getByTestId("rules-questions"), "the view has turned").toHaveCount(0);
      expect(await scrollers(), `${it[view]} is all on screen`).toEqual([]);
    }
  });
}
