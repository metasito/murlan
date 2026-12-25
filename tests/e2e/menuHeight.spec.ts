// A menu screen has to use the height it is given.
//
// #585: several screens rendered their content to a byte-identical bottom
// pixel whether the window was 390px tall or 834px, so a tablet got a void.
// The honest form of that finding is the measurement itself — the same screen
// at two heights, and where its content ends in each.

import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { goToOnlineLobby, createRoom } from "./helpers/online";
import { tapPoint } from "./helpers/press";
import { settled } from "./helpers/settle";
import { PHONES } from "./helpers/phones";
import { button, cutKeys, GUIDE_AND_ROOM_PLACES, LOCALES, lyingDown, nothingTouches, OPENED_IN, SETTLE_CEILING_MS, WORDS } from "./helpers/menuPlaces";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import type { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";

test.use({ reducedMotion: "reduce" });

// The handset comes from the one list that holds them; the iPad has no entry
// there because that file is the phones the *table* is laid out for.
const PHONE_LANDSCAPE = PHONES.find((p) => p.name === "iPhone 12")!;
const PHONE_PORTRAIT = { width: PHONE_LANDSCAPE.height, height: PHONE_LANDSCAPE.width };
const TABLET_LANDSCAPE = { width: 1112, height: 834 };
const TABLET_PORTRAIT = { width: 834, height: 1112 };

interface Screen {
  name: string;
  /**
   * The share of the tall window the content has to reach. Stated per screen
   * rather than once, because a list that grows and a short form that centres
   * are both right answers and one bar cannot ask for both: a radio group
   * stretched to 800px is padding pretending to be design.
   *
   * Each sits well under what its screen actually reaches, and far above what
   * the defect did (#585). A bar set just under the passing value would go red on a font-metric
   * change rather than on the defect coming back, and a check that goes red at
   * random gets disabled and then lies (#118).
   */
  fill: number;
  /** Whether the tall window still scrolls; one that does has no slack, so `fill` is not owed. */
  scrolls: boolean;
  open: (page: Page) => Promise<void>;
}

const SCREENS: Screen[] = [
  // Two short forms in two columns: they centre, so the divider between them
  // spans a composition rather than a void.
  {
    name: "/(online)",
    fill: 0.6,
    scrolls: false,
    open: async (page) => {
      await goToOnlineLobby(page);
    },
  },
  // Already elastic before this ticket — the seat list takes the slack. Here
  // to keep it that way, and because a suite where nothing passes proves
  // nothing about the ones that fail.
  {
    name: "/(online)/room",
    fill: 0.9,
    scrolls: false,
    open: async (page) => {
      await goToOnlineLobby(page);
      await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
    },
  },
];

/**
 * The bottom edge of the lowest piece of *content*: text and controls, never a
 * background. The felt is full-bleed, so a box that counted it would report
 * every screen as using its whole viewport and no screen as having any slack.
 *
 * `NotificationBanner` never returns null — it parks off the top edge with
 * nothing to say — which is why anything at or above zero is discarded.
 */
async function contentBottom(page: Page): Promise<number> {
  return page.evaluate(() => {
    let low = 0;
    for (const el of Array.from(document.querySelectorAll("*"))) {
      // Upper-cased before comparing: `tagName` is case-preserving inside SVG,
      // so an inline `<svg>` answers "svg" and an icon drawn by
      // react-native-svg would go unmeasured.
      const paints =
        el.childElementCount === 0 &&
        ((el.textContent ?? "").trim() !== "" ||
          ["INPUT", "IMG", "SVG", "TEXTAREA"].includes(el.tagName.toUpperCase()));
      if (!paints) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.bottom <= 0) continue;
      low = Math.max(low, box.bottom);
    }
    return Math.round(low);
  });
}

/** Re-lays the screen out at `size` and reports where its content ends. */
async function bottomAt(
  page: Page,
  size: { width: number; height: number }
): Promise<number> {
  await page.setViewportSize(size);
  // A resize reaches the layout through a `resize` listener, `setState` and the
  // React scheduler, so a frame or two is not a settle: measured early, this
  // reads the *old* layout and reports a void the screen has not got.
  await settled(page, SETTLE_CEILING_MS);
  return contentBottom(page);
}

/**
 * Whether anything on the screen can actually be scrolled to.
 *
 * A box extending past the viewport is not the same question: `MenuCard` is
 * `overflow: 'hidden'`, so a card that grew past the window would report a
 * bottom far below it while silently clipping its own tail — and skipping on
 * that reading would excuse the one failure `grow` can cause.
 */
async function scrolls(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("*")).some((el) => {
      const overflowY = getComputedStyle(el).overflowY;
      return (
        (overflowY === "auto" || overflowY === "scroll") &&
        el.scrollHeight > el.clientHeight + 1
      );
    })
  );
}

// The hub has nothing to scroll, so on a window shorter than any handset in `phones.ts` its two
// ways on must still both be whole on the screen.
test("the online lobby keeps both its ways on in the shortest window", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 480 });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("h"));
  await goToOnlineLobby(page);
  await settled(page, SETTLE_CEILING_MS);
  await page.getByLabel(it["onlineLobby.roomCodeA11yLabel"]).fill("ABC123");
  for (const name of [it["onlineLobby.createRoom"], it["onlineLobby.enter"]]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
});

for (const screen of SCREENS) {
  for (const [orientation, short, tall] of [
    ["landscape", PHONE_LANDSCAPE, TABLET_LANDSCAPE],
    ["portrait", PHONE_PORTRAIT, TABLET_PORTRAIT],
  ] as const) {
    test(`${screen.name} uses the height a tablet gives it, in ${orientation}`, async ({
      page,
      baseURL,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(short);
      await openApp(page, baseURL!);
      await registerNewAccount(page, uniqueUsername("h"));
      await screen.open(page);

      // `MENU_HEIGHT_CAPTURE=<dir>` photographs what the numbers describe,
      // as the #585 fix's own capture run did.
      const capture = process.env.MENU_HEIGHT_CAPTURE;
      const slug = screen.name.replace(/[^a-z]+/gi, "-").replace(/^-|-$/g, "");
      const shoot = async (at: string) => {
        if (capture) await page.screenshot({ path: `${capture}/${slug}__${at}.png` });
      };

      const onPhone = await bottomAt(page, short);
      await shoot(`phone-${orientation}`);
      const onTablet = await bottomAt(page, tall);
      await shoot(`tablet-${orientation}`);
      const owed = Math.round(tall.height * screen.fill);
      console.log(
        `HEIGHT\t${screen.name}\t${orientation}\t${short.height}px→y=${onPhone}\t` +
          `${tall.height}px→y=${onTablet}\towed=${owed}`
      );

      // A screen with more content than the tall window holds scrolls; it has
      // no slack to strand, and an identical bottom there means "the same
      // content", not "a void" (/rules, /profile).
      expect(await scrolls(page), `whether ${screen.name} scrolls at ${tall.height}px`).toBe(screen.scrolls);
      if (screen.scrolls) return;

      expect(
        onTablet,
        `${screen.name} ended at y=${onPhone} in a ${short.height}px window and y=${onTablet} in a ` +
          `${tall.height}px one; it has to reach y=${owed} to have used the height it was given`
      ).toBeGreaterThanOrEqual(owed);
    });
  }
}

// The ladder's card sizes to its rows, so on a tall portrait window the board
// ends with its content; a card that grew to fill the window would end near 1500.
test("/leaderboard sizes its board to its content on a tall portrait window", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 1600 });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("h"));
  await page.goto("/leaderboard");
  await page.getByText("Classifica", { exact: true }).first().waitFor();
  await settled(page, SETTLE_CEILING_MS);
  const board = (await page.getByTestId("ladder-board").boundingBox())!;
  expect(board.y + board.height).toBeLessThan(1100);
});

const HD = { width: 1920, height: 1080 };
/** Under both sides of the window `lib/device/orientation.tsx` stops growing a menu's layout at. */
const DESIGNED = { width: 1152, height: 720 };

test("a menu and its dialog are drawn larger on a desktop, and a drag still follows the pointer", async ({ page, baseURL }) => {
  await page.setViewportSize(DESIGNED);
  await openApp(page, baseURL!);
  const play = page.getByTestId("home-hero");
  const small = (await play.boundingBox())!;
  await page.setViewportSize(HD);
  await settled(page, SETTLE_CEILING_MS);
  const large = (await play.boundingBox())!;
  // Home's words are as wide as its window allows, at either size.
  expect(large.height / small.height).toBeCloseTo(HD.width / DESIGNED.width, 1);
  expect(large.width / small.width).toBeCloseTo(HD.width / DESIGNED.width, 1);
  const reach = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  expect(reach, "the enlarged menu reaches past its window").toEqual([HD.width, HD.height]);

  await page.getByRole("button", { name: "Impostazioni" }).click();
  const slider = page.getByRole("slider").first();
  await expect(slider).toHaveAttribute("aria-valuenow", "100");
  await settled(page, SETTLE_CEILING_MS);
  const track = (await slider.boundingBox())!;
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width - 12, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, y, { steps: 12 });
  await page.mouse.up();
  const now = Number(await slider.getAttribute("aria-valuenow"));
  expect(Math.abs(now - 50), `the knob stopped at ${now}% under a pointer at half`).toBeLessThan(8);

  await tapPoint(page, 8, HD.height / 2);
  await expect(slider, "a press beside the dialog did not close it").toBeHidden();
});

/** How far each scroller of the page in front goes on past its foot, where it does. */
const goesPastItsFoot = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.getBoundingClientRect().height > 0 && el.scrollHeight > el.clientHeight + 1)
      .map((el) => `${el.dataset.testid ?? "a scroller"} holds ${el.scrollHeight} in ${el.clientHeight}`)
  );

for (const locale of LOCALES) {
  test(`settings and personalise do not scroll lying down, signed out and in, in ${locale}`, async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    const say = (key: keyof typeof en) => WORDS[locale][key];
    const told: string[] = [];
    const look = async (view: string) => {
      for (const size of lyingDown(locale)) {
        await page.setViewportSize(size);
        await settled(page, SETTLE_CEILING_MS);
        for (const fault of [...(await goesPastItsFoot(page)), ...(await cutKeys(page, [], false))]) told.push(`${view} ${size.width}x${size.height}: ${fault}`);
      }
    };
    const both = async (who: string) => {
      await page.goto("/");
      await button(page, say("home.settingsA11yLabel")).click();
      await page.getByRole("tab", { name: say("settings.viewHelp") }).waitFor();
      await look(`${who}, settings`);
      await page.getByRole("tab", { name: say("settings.viewAccount") }).click();
      await look(`${who}, account`);
      await page.getByRole("tab", { name: say("settings.viewHelp") }).click();
      await look(`${who}, help`);
      await button(page, say("settings.reportBug")).click();
      await page.getByLabel(say("settings.reportBugFieldA11yLabel")).waitFor();
      await look(`${who}, report`);
      await page.goto("/profile");
      if (who === "signed in") {
        await page.getByRole("tab", { name: say("profile.achievementsTitle") }).click();
        await page.getByTestId("profile-achievements").waitFor();
        await look(`${who}, medals`);
        await page.getByRole("tab", { name: say("home.customize") }).click();
      }
      await page.getByTestId("profile-look").waitFor();
      await look(`${who}, personalise`);
    };
    await page.setViewportSize(OPENED_IN);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("still"));
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    await both("signed in");
    await page.context().clearCookies();
    await page.evaluate(([key, value]) => {
      window.localStorage.clear();
      window.localStorage.setItem(key, value);
    }, [LOCALE_KEY, locale]);
    await both("signed out");
    expect(told).toEqual([]);
  });
}

nothingTouches("the rules, the lesson, the settings or a room", GUIDE_AND_ROOM_PLACES);
