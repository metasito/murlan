// tests/e2e/bannerDisplaces.spec.ts — a banner floats, moves nothing and sits on top of no control.
//
// A notification is an interruption, not a lid: the audit found a rate-limit
// banner on the online hub covering the mode selector outright, which is the
// one thing the player opened that screen to use. This asserts the general
// shape rather than that one case — no visible control's box may intersect the
// banner's box — so the next screen that lets a banner swallow a control fails
// here.
//
// Only a browser can answer it. `react-test-renderer` never runs flexbox, so a
// native test can assert the banner's declared `top` and learn nothing about
// what is underneath it.
import type { Locator, Page, WebSocketRoute } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { tapPoint } from "./helpers/press";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";
import { Reading } from "../../lib/tokens";

const FRIENDS_BUTTON = /^Amici/;
const BANNER = '[data-testid="notification-banner"]';

/**
 * The ceiling on each of the two waits below.
 *
 * This spec builds its own context, so it does not get the reduced motion the
 * `page` fixture emulates and both animations really run. `settled` returns as
 * soon as what it watches holds still, so in the ordinary case this bounds
 * nothing; what it has to guarantee is that a banner which never settles is
 * still a *live* banner when it is measured. It dismisses itself
 * `Reading.notice` after landing, so both ceilings together stay inside that.
 */
const STILL_MS = Reading.notice / 4;

/** Real handsets and a real tablet, both ways up. A banner costs most where the window is shortest. */
const VIEWPORTS = [
  { name: "phone portrait", width: 390, height: 844 },
  { name: "phone landscape", width: 844, height: 390 },
  { name: "tablet landscape", width: 1112, height: 834 },
] as const;

interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Every control the player can reach, with its box — excluding the banner's
 * own close button, which is allowed to be inside the banner.
 */
async function controls(page: Page): Promise<{ label: string; box: Box }[]> {
  return page.evaluate((bannerSelector) => {
    const banner = document.querySelector(bannerSelector);
    const out: { label: string; box: Box }[] = [];
    const nodes = document.querySelectorAll(
      'button, input, textarea, select, [role="button"], [role="textbox"]'
    );
    for (const el of Array.from(nodes)) {
      if (banner && banner.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
      const label =
        el.getAttribute("aria-label") ||
        (el.textContent ?? "").trim().slice(0, 40) ||
        el.tagName.toLowerCase();
      out.push({ label, box: { x: r.x, y: r.y, width: r.width, height: r.height } });
    }
    return out;
  }, BANNER);
}

/** Raises a real banner on the friends screen by sending a friend request. */
async function raiseBanner(page: Page, target: string): Promise<void> {
  await page.getByRole("textbox", { name: copy["friends.searchByUsername"] }).fill(target);
  await page.getByRole("button", { name: copy["friends.searchButtonA11yLabel"] }).click();
  const send = page.getByRole("button", {
    name: copy["friends.sendRequestA11yLabel"].replace("{{username}}", target),
  });
  await send.click();
  await expect(page.locator(BANNER)).toContainText(copy["friends.requestSentTitle"], {
    timeout: 15_000,
  });
}

test("a banner covers no control on the page that raised it", async ({
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(4 * 60_000);

  const context = await browser.newContext({ locale: "it-IT" });
  const page = await context.newPage();

  try {
    // A recipient per viewport: a second request to the same one is refused with a 409.
    const targets = VIEWPORTS.map(() => uniqueUsername("e2ebandst"));
    for (const username of targets) {
      const registered = await request.post(`${baseURL}/api/auth/register`, {
        data: { username, email: `${username}@example.test`, password: "e2e-test-pw" },
      });
      expect(registered.status(), `registering ${username}`).toBe(202);
    }

    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("e2ebandsa"));

    for (const [i, viewport] of VIEWPORTS.entries()) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.getByRole("button", { name: FRIENDS_BUTTON }).first().click();
      await page.waitForURL(/\/friends/);
      await settled(page, 2_000);

      await raiseBanner(page, targets[i]);
      expect(await coveredControls(page), `at ${viewport.name}`).toEqual([]);

      // Back to a screen that can reach /friends again for the next viewport.
      await page.goBack();
      await settled(page, 2_000);
    }
  } finally {
    await context.close();
  }
});

/** What a landed banner lies over. */
async function coveredControls(page: Page): Promise<string[]> {
  await settled(page, STILL_MS, BANNER);
  await settled(page, STILL_MS);
  const banner = (await page.locator(BANNER).boundingBox())!;
  const covered = (await controls(page)).filter((c) => overlaps(c.box, banner));
  return covered.map((c) => `${c.label} @ y=${Math.round(c.box.y)}, under the banner at y=${Math.round(banner.y)}…${Math.round(banner.y + banner.height)}`);
}

const boxesOf = async (page: Page) => (await controls(page)).map(({ label, box }) => `${label} ${[box.x, box.y, box.width, box.height].map(Math.round)}`);

const ELSEWHERE: { name: string; open: (page: Page) => Promise<unknown> }[] = [
  { name: "home", open: (page) => page.goto("/") },
  { name: "the friends' room", open: (page) => page.goto("/(online)") },
  { name: "a page", open: (page) => page.goto("/leaderboard") },
  {
    name: "the waiting room",
    open: async (page) => {
      await page.goto("/(online)");
      await page.getByRole("button", { name: copy["onlineLobby.createRoom"], exact: true }).click();
      await page.getByTestId("room-code").waitFor();
    },
  },
];

test("a banner that comes to home, a room or a page covers no control and moves none", async ({ page, baseURL }) => {
  test.setTimeout(4 * 60_000);
  // The server's own frame, from the server's side of the socket: a real request per window would run into its limits.
  const sockets: { live?: WebSocketRoute } = {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    ws.connectToServer();
    sockets.live = ws;
  });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2ebanrcv"));
  const failures: string[] = [];
  for (const { name, open } of ELSEWHERE) {
    for (const [i, viewport] of VIEWPORTS.entries()) {
      const from = `Teuta${i}`;
      await page.setViewportSize(viewport);
      if (i === 0) await open(page);
      await settled(page, 2_000);
      const before = await boxesOf(page);
      sockets.live!.send(`42${JSON.stringify(["friend:request_incoming", { from }])}`);
      await expect(page.locator(BANNER)).toContainText(from, { timeout: 15_000 });
      const where = `${name}, ${viewport.name}`;
      failures.push(...(await coveredControls(page)).map((c) => `${where}: ${c}`));
      const after = await boxesOf(page);
      // The friends key takes the number of what waits into its name.
      const place = (box: string) => box.slice(box.lastIndexOf(" "));
      if (before.map(place).join() !== after.map(place).join()) failures.push(`${where}: moved ${before.filter((b, i) => place(b) !== place(after[i] ?? "")).join("; ")}`);
    }
  }
  expect(failures).toEqual([]);
});

test("a banner closes at a click and at a touch, on its words and on its cross, and takes no press outside its card", async ({
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(2 * 60_000);
  const context = await browser.newContext({ locale: "it-IT", hasTouch: true, viewport: VIEWPORTS[2] });
  const page = await context.newPage();
  const banner = page.locator(BANNER);
  const words = banner.getByRole("button", { name: copy["friends.requestSentTitle"] });
  const cross = banner.getByRole("button", { name: copy["notificationBanner.closeA11yLabel"] });
  const centre = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const ways = [
    { name: "a click on its words", press: async () => tapPoint(page, ...(await centre(words))) },
    { name: "a click on its cross", press: async () => tapPoint(page, ...(await centre(cross))) },
    { name: "a touch on its words", press: async () => page.touchscreen.tap(...(await centre(words))) },
    { name: "a touch on its cross", press: async () => page.touchscreen.tap(...(await centre(cross))) },
  ];

  try {
    const targets = ways.map(() => uniqueUsername("e2ebantap"));
    for (const username of targets) {
      const registered = await request.post(`${baseURL}/api/auth/register`, {
        data: { username, email: `${username}@example.test`, password: "e2e-test-pw" },
      });
      expect(registered.status(), `registering ${username}`).toBe(202);
    }
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("e2ebantapa"));
    await page.getByRole("button", { name: FRIENDS_BUTTON }).first().click();
    await page.waitForURL(/\/friends/);

    for (const [i, way] of ways.entries()) {
      await raiseBanner(page, targets[i]);
      await settled(page, STILL_MS, BANNER);
      const swallowed = await banner.evaluate((el) => {
        const card = el.getBoundingClientRect();
        const outside = [[card.left - 4, card.top + card.height / 2], [card.left + card.width / 2, card.bottom + 4]];
        return outside.filter(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      });
      expect(swallowed, "the banner swallows a press outside its card").toEqual([]);
      await way.press();
      await expect(banner, `${way.name} left the banner up`).toHaveCSS("opacity", "0", { timeout: Reading.notice / 4 });
    }
  } finally {
    await context.close();
  }
});
