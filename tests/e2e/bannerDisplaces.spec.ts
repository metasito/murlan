// tests/e2e/bannerDisplaces.spec.ts — a banner floats, moves nothing and sits on top of no control.
//
// A notification is an interruption, not a lid: the audit found a rate-limit
// banner on the online hub covering the mode selector outright, which is the
// one thing the player opened that screen to use. This asserts the general
// shape rather than that one case — no visible control's box may intersect the
// banner's box — so the next screen that lets a banner swallow a control fails
// here. Words and faces are held to it as controls are: a notice stands where the screen's own
// name is, which gives way to it, and over nothing else.
//
// Only a browser can answer it. `react-test-renderer` never runs flexbox, so a
// native test can assert the banner's declared `top` and learn nothing about
// what is underneath it.
import type { Browser, Locator, Page, WebSocketRoute } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { tapPoint } from "./helpers/press";
import { settled } from "./helpers/settle";
import { sideBySide } from "./helpers/sideBySide";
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
 * `Reading.slab` after landing, so both ceilings together stay inside that.
 */
const STILL_MS = Reading.slab / 4;

/** Real handsets and a real tablet, both ways up. A banner costs most where the window is shortest. */
const VIEWPORTS = [
  { name: "phone portrait", width: 390, height: 844 },
  { name: "phone landscape", width: 844, height: 390 },
  { name: "small phone landscape", width: 568, height: 320 },
  { name: "tablet landscape", width: 1112, height: 834 },
] as const;

/** A page inside a Modal has the notice drawn over it once more. */
const bannerOn = (page: Page) => page.locator(BANNER).last();

interface Box { x: number; y: number; width: number; height: number }

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Every control the player can reach, with its box — excluding the banner's
 * own close button, which is allowed to be inside the banner.
 */
async function controls(page: Page): Promise<{ label: string; box: Box }[]> {
  return page.evaluate((bannerSelector) => {
    const out: { label: string; box: Box }[] = [];
    const front = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].filter((d) => d.getBoundingClientRect().width > 0).at(-1) ?? document;
    const nodes = front.querySelectorAll(
      'button, input, textarea, select, [role="button"], [role="textbox"]'
    );
    for (const el of Array.from(nodes)) {
      if (el.closest(bannerSelector)) continue;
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

/** Every word, and every face, that is there to be seen: what gives way to the banner is not. */
async function seenWords(page: Page): Promise<{ label: string; box: Box }[]> {
  return page.evaluate((bannerSelector) => {
    const out: { label: string; box: Box }[] = [];
    const modal = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].filter((d) => d.getBoundingClientRect().width > 0).at(-1);
    const root = modal ?? document.body;
    const seen = (el: Element) => {
      let faint = 1;
      for (let p: Element | null = el; p; p = p.parentElement) faint *= Number(getComputedStyle(p).opacity);
      return faint > 0.05 && el.checkVisibility({ visibilityProperty: true }) && !el.closest(bannerSelector);
    };
    /** What the scrollers over it leave to see. */
    const add = (label: string, el: Element, r: DOMRect) => {
      let [l, t, right, b] = [r.left, r.top, r.right, r.bottom];
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === "visible") continue;
        const c = p.getBoundingClientRect();
        [l, t, right, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(right, c.right), Math.min(b, c.bottom)];
      }
      if (right - l > 1 && b - t > 1 && b > 0 && t < innerHeight) out.push({ label, box: { x: l, y: t, width: right - l, height: b - t } });
    };
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const el = node.parentElement!;
      if (!node.textContent!.trim() || el.closest("script, style") || !seen(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) add(`"${node.textContent!.trim().slice(0, 40)}"`, el, line);
    }
    for (const face of root.querySelectorAll('[data-testid="portrait"], [data-testid="figure"]')) if (seen(face)) add("a face", face, face.getBoundingClientRect());
    return out;
  }, BANNER);
}

/** Raises a real banner on the friends screen by sending a friend request. */
async function raiseBanner(page: Page, target: string): Promise<void> {
  const add = page.getByRole("button", { name: copy["friends.sectionAddFriend"], exact: true });
  const field = page.getByRole("textbox", { name: copy["friends.searchByUsername"] });
  await add.or(field).first().waitFor();
  if (await add.isVisible()) await add.click();
  await page.getByRole("textbox", { name: copy["friends.searchByUsername"] }).fill(target);
  await page.getByRole("button", { name: copy["friends.searchButtonA11yLabel"] }).click();
  const send = page.getByRole("button", {
    name: copy["friends.sendRequestA11yLabel"].replace("{{username}}", target),
  });
  await send.click();
  await expect(bannerOn(page)).toContainText(copy["friends.requestSentTitle"], {
    timeout: 15_000,
  });
}

/** What a landed banner lies over. */
async function coveredControls(page: Page): Promise<string[]> {
  await settled(page, STILL_MS, BANNER);
  await settled(page, STILL_MS);
  // The slab itself: the box it hangs in is as tall as the row and lets every press through.
  const banner = (await bannerOn(page).locator("> *").first().boundingBox())!;
  const covered = [...(await controls(page)), ...(await seenWords(page))].filter((c) => overlaps(c.box, banner));
  return covered.map((c) => `${c.label} @ y=${Math.round(c.box.y)}, under the banner at y=${Math.round(banner.y)}…${Math.round(banner.y + banner.height)}`);
}

const boxesOf = async (page: Page) => (await controls(page)).map(({ label, box }) => `${label} ${[box.x, box.y, box.width, box.height].map(Math.round)}`);

type Way = { name: string; open: (page: Page) => Promise<unknown> };
/** Each part is looked at in a page of its own, all at once: most of it is waiting for a banner to come, to rest and to go. */
const ELSEWHERE: Way[][] = [
  [
    { name: "home", open: (page) => page.goto("/") },
    { name: "the friends' room", open: (page) => page.goto("/(online)") },
    {
      name: "the waiting room",
      open: async (page) => {
        await page.goto("/(online)");
        await page.getByRole("button", { name: copy["onlineLobby.createRoom"], exact: true }).click();
        await page.getByTestId("room-code").waitFor();
      },
    },
  ],
  [
    { name: "a page", open: (page) => page.goto("/leaderboard") },
    { name: "the friends", open: (page) => page.goto("/friends") },
    { name: "the profile", open: (page) => page.goto("/profile") },
  ],
  [
    { name: "an account form", open: (page) => page.goto("/verify-email") },
    {
      name: "the settings",
      open: async (page) => {
        await page.goto("/");
        await page.getByRole("button", { name: copy["home.settingsA11yLabel"], exact: true }).click();
        await page.getByRole("tab", { name: copy["settings.viewHelp"] }).click();
      },
    },
    {
      name: "a report",
      open: async (page) => {
        await page.getByRole("button", { name: copy["settings.reportBug"], exact: true }).click();
        await page.getByLabel(copy["settings.reportBugFieldA11yLabel"]).fill("Il pulsante per giocare non risponde");
      },
    },
  ],
];

/** What a banner covers or moves on each of `places`, in every window. */
async function displacedIn(browser: Browser, baseURL: string, places: Way[]): Promise<string[]> {
  const context = await browser.newContext({ locale: "it-IT" });
  try {
    return await displacedOn(await context.newPage(), baseURL, places);
  } finally {
    await context.close();
  }
}

async function displacedOn(page: Page, baseURL: string, places: Way[]): Promise<string[]> {
  // The server's own frame, from the server's side of the socket: a real request per window would run into its limits.
  const sockets: { live?: WebSocketRoute } = {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    ws.connectToServer();
    sockets.live = ws;
  });
  await openApp(page, baseURL);
  await registerNewAccount(page, uniqueUsername("e2ebanrcv"));
  const failures: string[] = [];
  // It leaves its place before it fades.
  const up = () => bannerOn(page).evaluate((el) => { const { opacity, transform } = getComputedStyle(el); return opacity === "1" && (transform === "none" || Math.abs(new DOMMatrix(transform).m42) < 0.5); }).catch(() => false);
  // The friends key takes the number of what waits into its name.
  const place = (box: string) => box.slice(box.lastIndexOf(" "));
  let sent = 0;
  for (const { name, open } of places) {
    const before: string[][] = [];
    for (const [i, viewport] of VIEWPORTS.entries()) {
      await page.setViewportSize(viewport);
      if (i === 0) {
        await open(page);
        // What a page is still waiting for moves its controls as it comes, with or without a banner.
        await page.getByRole("button").first().waitFor();
        await expect(page.getByRole("progressbar")).toHaveCount(0, { timeout: 30_000 });
      }
      await settled(page, 2_000);
      before.push(await boxesOf(page));
    }
    for (const [i, viewport] of VIEWPORTS.entries()) {
      await page.setViewportSize(viewport);
      let covered: string[] = [];
      let after: string[] = [];
      // One banner is looked at in every window it lasts for; what was read as it went is read anew under the next.
      // Bounded: a runner too slow to read inside one banner's life fails here, naming the window,
      // instead of re-injecting until the test timeout.
      let readings = 0;
      do {
        if (++readings > 3) throw new Error(`${name}, ${viewport.name}: the banner went before it could be read, three times`);
        if (!(await up())) {
          const from = `Teuta${sent++}`;
          sockets.live!.send(`42${JSON.stringify(["friend:request_incoming", { from }])}`);
          await expect(bannerOn(page)).toContainText(from, { timeout: 15_000 });
        }
        covered = await coveredControls(page);
        after = await boxesOf(page);
      } while (!(await up()));
      const where = `${name}, ${viewport.name}`;
      failures.push(...covered.map((c) => `${where}: ${c}`));
      if (before[i].map(place).join() !== after.map(place).join()) failures.push(`${where}: moved ${before[i].filter((b, k) => place(b) !== place(after[k] ?? "")).join("; ")}`);
    }
    // The next page is read without one.
    await expect(bannerOn(page)).toHaveCSS("opacity", "0", { timeout: 2 * Reading.notice });
  }
  return failures;
}

test("a banner that comes to home, a room or a page covers no control and moves none", async ({ browser, baseURL }) => {
  test.setTimeout(6 * 60_000);
  const told = await sideBySide(ELSEWHERE.map((places) => () => displacedIn(browser, baseURL!, places)));
  expect(told.flat()).toEqual([]);
});

test("a banner covers no control on the page that raised it, closes at a click and at a touch, and takes no press outside its card", async ({
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(4 * 60_000);
  const context = await browser.newContext({ locale: "it-IT", hasTouch: true, viewport: VIEWPORTS[0] });
  const page = await context.newPage();
  const banner = bannerOn(page);
  const words = banner.getByRole("button", { name: copy["friends.requestSentTitle"] });
  const centre = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const ways = [
    { name: "a click on its words", press: async () => tapPoint(page, ...(await centre(words))) },
    { name: "a touch on its words", press: async () => page.touchscreen.tap(...(await centre(words))) },
  ];

  try {
    // A recipient per banner: a second request to the same one is refused with a 409.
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
      const viewport = VIEWPORTS[i % VIEWPORTS.length];
      await page.setViewportSize(viewport);
      await settled(page, 2_000);
      await raiseBanner(page, targets[i]);
      expect(await coveredControls(page), `at ${viewport.name}`).toEqual([]);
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
