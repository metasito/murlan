// tests/e2e/tableFit.spec.ts — the game table stays inside the screen.
//
// A side seat's card fan is deliberately wider than the column that holds it:
// it leans in over the felt the way a real player's hand does. That only works
// if the overflow points inward. It used to be centred, so half of it hung off
// the side of the screen — at every viewport, since the fan is a fixed size —
// taking the avatar and the player's name with it. Nothing in the unit suite
// can see that: it is a property of the laid-out box, so it is measured in a
// real browser here, next to the tap-target sweep for the same reason.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, startOfflineGame } from "./helpers/navigation";
import { openSeededGame, offlineSave, resumeOnVirtualClock, resumeSaved, DEAL_SIZE } from "./helpers/offlineSeed";
import type { OfflineSave } from "../../lib/offlineSave";
import { openOnlineTable } from "./helpers/onlineTable";
import { OTHERS_PLAY, YOUR_TURN_PREFIX } from "./helpers/labels";
import { playAnyLegal } from "./helpers/bot.ts";
import { seenRects } from "./helpers/drawnRects";
import { TAP_MS } from "./helpers/press";
import { HAND_CARDS, TABLE_SCREEN, TABLE_STATE } from "./helpers/selectors.ts";
import { atRest } from "./helpers/settle";
import { installVirtualClock, step, STEP_MS, stepFrames, stepUntil } from "./helpers/virtualClock";
import { tableLayout } from "../../components/tableLayout";
import { crowded } from "../../components/tableRects";

const TOP_NAME = '[data-testid="top-seat"] [data-testid="seat-name"]';

/** The clear air every figure's picture keeps at each side, of its width. */
const FIGURE_AIR = 0.13;

const VIEWPORTS = [
  { name: "small phone landscape", width: 667, height: 375 },
  { name: "large phone landscape", width: 844, height: 390 },
  { name: "tablet landscape", width: 1112, height: 834 },
];

// Four seats is the only arrangement that fills both side columns, and two is
// the only one that fills neither — between them every side slot is exercised.
const SEATS = [4, 2] as const;

/** One failure leaves the other sizes of its table still judged. */
const soft = expect.configure({ soft: true });

/** The table laid out again at `vp`'s size, and still. */
async function turnTo(page: Page, vp: { width: number; height: number }): Promise<void> {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await atRest(page, TABLE_SCREEN);
}

for (const playerCount of SEATS) {
  test(`the table fits every screen, ${playerCount} players`, async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    // Seeded rather than played through the lobby: this measures a laid-out
    // table, and four clicks and a deal animation are not part of that. On
    // a loaded runner they were the whole test budget (#152).
    await openSeededGame(page, baseURL!, playerCount);
    for (const vp of VIEWPORTS) {
      await turnTo(page, vp);

      // Laid-out boxes only, and only ones nothing clips. An SVG's bounding
      // box can be far wider than the ink it paints, and a big hand's card
      // row is deliberately wider than the screen inside a horizontal
      // ScrollView — neither is visible overflow.
      const escaping = await page.evaluate(({ viewportWidth, figureAir }) => {
        const table = document.querySelector('[data-testid="game-table"]');
        if (!table) throw new Error("the table never rendered");
        const out: { label: string; left: number; right: number }[] = [];
        const isClipped = (el: Element) => {
          for (let a = el.parentElement; a && a !== table; a = a.parentElement) {
            if (getComputedStyle(a).overflowX !== "visible") return true;
          }
          return false;
        };

        for (const el of table.querySelectorAll("div")) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const drawn = [el, el.firstElementChild].some((e) => e && getComputedStyle(e).backgroundImage.includes("url("));
          const air = drawn && el.closest('[data-testid="seat-figure"]') ? figureAir * r.width : 0;
          if (r.left + air >= -0.5 && r.right - air <= viewportWidth + 0.5) continue;
          if (isClipped(el)) continue;
          out.push({
            label: el.getAttribute("aria-label") ?? el.className ?? "div",
            left: Math.round(r.left),
            right: Math.round(r.right),
          });
        }
        return out;
      }, { viewportWidth: vp.width, figureAir: FIGURE_AIR });

      soft(
        escaping,
        `${vp.name}, ${playerCount} players: these parts of the table render off the side of a ${vp.width}px screen: ` +
          escaping.map((e) => `${e.label} (${e.left}…${e.right})`).join("; ")
      ).toEqual([]);
    }
  });
}

// ─── The top seat's name ──────────────────────────────────────────────────────
//
// The name's line ends before the score — anything wider is drawn under it. `numberOfLines={1}` alone truncates nothing unless the
// name's own run is width-capped, so an unbounded username either widens the
// line or overflows it — neither is visible to react-test-renderer, which
// never runs flexbox. Only a browser sees whether the line held its width and
// the overrun name actually clips.
test.describe("the top seat's name", () => {
  // Both well past any reasonable cap, and of deliberately different lengths —
  // a line that is actually capped renders both at the same width; one that
  // merely grows to fit its content renders the longer of the two wider.
  const LONG_NAME_A = "Konstantinopolitanosovicka Maximilliana Alexandreea Konstantinopolitanosovicka";
  const LONG_NAME_B = LONG_NAME_A + " " + LONG_NAME_A;

  /** A 2-seat offline save with `name` on the move. */
  function nameSave(name: string): OfflineSave {
    return offlineSave({ seats: 2, turn: 1, hand: DEAL_SIZE[2], names: ["Ana", name], personalities: [undefined, "luan"] });
  }

  /** The name's drawn width on every viewport, and what clips it there. */
  async function measured(page: Page, baseURL: string, name: string) {
    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await resumeSaved(page, baseURL, nameSave(name), { holdTurn: true });
    await expect(page.locator(TOP_NAME), "the seat is named").toContainText(name);
    const out: { width: number; clippedBy: string | null }[] = [];
    for (const vp of VIEWPORTS) {
      await turnTo(page, vp);
      out.push(
        await page.locator(TOP_NAME).evaluate((el) => {
          const search = (node: Element): Element | null => {
            if (node.scrollWidth > node.clientWidth + 1) return node;
            for (const child of Array.from(node.children)) {
              const found = search(child);
              if (found) return found;
            }
            return null;
          };
          const hit = search(el);
          return { width: el.getBoundingClientRect().width, clippedBy: hit ? getComputedStyle(hit).textOverflow : null };
        })
      );
    }
    return out;
  }

  test("a long username truncates within its line, on every viewport", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const a = await measured(page, baseURL!, LONG_NAME_A);
    const b = await measured(page, baseURL!, LONG_NAME_B);
    for (const [i, vp] of VIEWPORTS.entries()) {
      // The floor: a name laid out as an empty box would satisfy the equality below having drawn nothing on both runs.
      soft(a[i].width, `${vp.name}: the name has no width at all`).toBeGreaterThan(0);
      soft(
        b[i].width,
        `${vp.name}: the name is ${Math.round(a[i].width)}px wide for one long username and ` +
          `${Math.round(b[i].width)}px for a longer one — the line grew to fit the content instead of clipping it`
      ).toBeLessThan(a[i].width + 2);
      // The line held its width; now the name itself is what gave, with the ellipsis CSS this depends on applied.
      soft(b[i].clippedBy, `${vp.name}: nothing clips the name — the long name rendered in full`).toBe("ellipsis");
    }
  });
});

// ─── The felt has no frame ────────────────────────────────────────────────────
//
// The cloth runs edge to edge and the lamp is what shapes it. A framed table —
// a rounded box inset from the screen with a gold border round it — draws a lit
// rectangle in a dark room, which is the one thing a single overhead lamp
// cannot produce. Whether the paint reaches the device's own corners is a
// property of the composited page, so only a browser can answer it.

test.describe("the felt", () => {
  test("reaches all four screen edges, with no frame drawn round it", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const vp = { width: 844, height: 390 };
    await page.setViewportSize(vp);
    await openSeededGame(page, baseURL!, 4);
    await atRest(page, TABLE_SCREEN);

    const felt = await page.locator('[data-testid="table-felt"]').boundingBox();
    if (!felt) throw new Error("the felt never rendered");

    // The floor: a felt that laid out as an empty box would sit at 0,0 and
    // satisfy any check that only looked at its origin.
    expect(felt.width, "the felt has no width").toBeGreaterThan(0);
    expect(felt.height, "the felt has no height").toBeGreaterThan(0);

    for (const [edge, actual, want] of [
      ["left", felt.x, 0],
      ["top", felt.y, 0],
      ["right", felt.x + felt.width, vp.width],
      ["bottom", felt.y + felt.height, vp.height],
    ] as const) {
      expect(
        Math.round(actual),
        `the felt's ${edge} edge is at ${Math.round(actual)}, not the screen's ${want}`
      ).toBe(want);
    }

    // …and nothing over it draws a frame. A border on the play area is the
    // boxed-diagram look the full-bleed felt replaced, and it would pass every
    // measurement above while still being visible.
    const framed = await page.evaluate(() => {
      const table = document.querySelector('[data-testid="game-table"]');
      if (!table) throw new Error("the table never rendered");
      const out: string[] = [];
      for (const el of [table, ...table.querySelectorAll("div")]) {
        const s = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        // Only the big surfaces: a chip, a card and a seat all carry a rule of
        // their own, and are meant to.
        if (box.width < innerWidth * 0.8 || box.height < innerHeight * 0.8) continue;
        if (parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderLeftWidth) > 0) {
          out.push(`${el.className || "div"} (${s.borderTopWidth} ${s.borderTopColor})`);
        }
      }
      return out;
    });
    expect(framed, `these full-table surfaces draw a border: ${framed.join("; ")}`).toEqual([]);
  });
});

// ─── The bands the table is built from ───────────────────────────────────────
//
// The top seat is the tallest thing on the table after the hand, and it sizes
// itself: its name floats above the avatar and its fan hangs below, so the
// column's height is a property of the laid-out boxes rather than a number
// anyone wrote down. What is left between it and the hand is the field's, by
// construction — which only holds if the three never overlap and none of them
// leaves the felt. A fixed box and its content are two laid-out boxes, so only
// a browser can tell you they disagree.
//
// Four seats with bots is the worst case: the top seat carries a name and a
// bot badge at once, which is the tallest the column ever gets short of also
// having passed.

test.describe("the table's bands", () => {
  test("the top seat, the field and the hand share the felt without overlapping", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await openSeededGame(page, baseURL!, 4);
    await atRest(page, TABLE_SCREEN);

    const table = await page.locator('[data-testid="game-table"]').boundingBox();
    const seat = await page.locator('[data-testid="top-seat"]').boundingBox();
    const hand = await page.locator('[data-testid="btn-gioca"]').boundingBox();
    if (!table || !seat || !hand) throw new Error("the table never rendered");

    expect(
      seat.y,
      `the top seat (${Math.round(seat.y)}) starts above the felt (${Math.round(table.y)})`
    ).toBeGreaterThanOrEqual(table.y - 0.5);

    expect(
      seat.y + seat.height,
      `the top seat (${Math.round(seat.y)}…${Math.round(seat.y + seat.height)}) runs into ` +
        `the hand row (${Math.round(hand.y)}…), leaving the field nothing`
    ).toBeLessThanOrEqual(hand.y + 0.5);

    // The floor: a top seat that rendered as an empty box would satisfy both
    // bounds above having reserved nothing.
    expect(seat.height, "the top seat has no height at all").toBeGreaterThan(40);
    expect(
      hand.y - (seat.y + seat.height),
      "no band is left between the top seat and the hand for the field"
    ).toBeGreaterThan(0);
  });
});

// ─── The offline clock running out ────────────────────────────────────────────

/** locales/it.ts `game.autoPassTitle` — the offline clock expiring. */
const AUTO_PASS_TITLE = "Tempo scaduto: passi";
/** `offlineTurnSeconds("standard")` (lib/game/turnSchedule.ts), which EXPO_PUBLIC_E2E_FAST does not shorten. */
const OFFLINE_CLOCK_MS = 30_000;

/**
 * Plays on until an opponent's combination is on the table and it is the
 * viewer's turn — the only state in which the offline countdown runs
 * (`TURN_POLICY.offline.lead`). Leading is compulsory, so a lead
 * has to be played rather than waited out; GIOCA is the only judge of which
 * card is legal, exactly as in tests/e2e/helpers/bot.ts.
 */
async function waitForAnswerableTurn(page: Page): Promise<void> {
  const table = page.locator('[data-testid="game-table"]');

  await expect(async () => {
    const desc = (await table.getAttribute(TABLE_STATE)) ?? "";
    if (desc.startsWith(YOUR_TURN_PREFIX) && OTHERS_PLAY.test(desc)) return;
    if (desc.startsWith(YOUR_TURN_PREFIX)) await playAnyLegal(page);
    throw new Error("never reached a turn with a combination to answer");
  }).toPass({ timeout: 120_000, intervals: [200] });
}

test.describe("the offline clock running out", () => {
  test("floats the pass under its own title, and raises no banner over the table", async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.clock.install();
    await openApp(page, baseURL!);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all" });
    await page.locator('[data-testid="game-table"]').waitFor({ timeout: 60_000 });

    await waitForAnswerableTurn(page);
    for (let s = 0; s < OFFLINE_CLOCK_MS / 1000; s++) await page.clock.fastForward(1000);

    await expect(page.locator('[data-testid="notice-passFloat"]')).toContainText(AUTO_PASS_TITLE, { timeout: 15_000 });
    // The banner never unmounts; empty, it names nothing.
    await expect(page.locator('[data-testid="notification-banner"]')).not.toContainText(AUTO_PASS_TITLE);
  });
});

// ─── The table's own news ─────────────────────────────────────────────────────
//
// Online another seat's AFK pass is the table's to say, under its pile: a banner
// over the table covered the turn pill, the countdown and the seat across.
// A property of laid-out boxes, which only a browser can measure.

/** locales/it.ts `server.PLAYER_AFK_AUTO_PASS`, another seat's. */
const OTHER_SEAT_AFK = "non risponde";
/** playwright.config.ts `MURLAN_AFK_TIMEOUT_MS`. */
const SERVER_AFK_MS = 30_000;
const BANNER = '[data-testid="notification-banner"]';
/** Either shape of the table note: title over words, or one row. */
const NOTE = '[data-testid^="notice-tableNote"]';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The element's box once two samples agree: the note rises into place. */
async function settledBox(page: Page, selector: string): Promise<Box> {
  const locator = page.locator(selector);
  let previous = null as Box | null;
  let box = null as Box | null;
  await expect
    .poll(
      async () => {
        [previous, box] = [box, await locator.boundingBox()];
        return !!box && !!previous && box.y === previous.y && box.height === previous.height;
      },
      { message: `${selector} never settled into a stable position`, timeout: 10_000, intervals: [100] }
    )
    .toBe(true);
  return box!;
}

test.describe("the turn called over chosen cards", () => {
  const HOLDING = [
    ["5_clubs", "6_diamonds", "J_hearts", "2_hearts", "2_spades"],
    ["4_spades", "8_spades", "9_hearts", "Q_spades"],
  ];
  const CHOSEN = ["J_hearts", "2_hearts", "2_spades"];
  const REFUSED = "notice-rejectFloat";

  const tapped = async (page: Page, id: string) => {
    const box = (await page.getByTestId(id).boundingBox())!;
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 3);
    await page.mouse.down();
    await step(page, TAP_MS);
    await page.mouse.up();
    await step(page);
  };
  /** The key says why: how strong its words stand. */
  const askedOnTheKey = (page: Page) => page.evaluate(() => Number(getComputedStyle(document.querySelector('[data-testid="btn-gioca-sub"]')!.parentElement!).opacity));

  /** How much of the words is drawn, and the hand cards they touch. */
  const readCalled = () => {
    const strip = document.querySelector('[data-testid="your-turn"]')!;
    const text = [...strip.querySelectorAll("*")].filter((el) => el.children.length === 0 && el.textContent !== "").at(-1)!;
    let shown = 1;
    for (let el: Element | null = text; el; el = el.parentElement) shown *= Number(getComputedStyle(el).opacity);
    const w = text.getBoundingClientRect();
    const under = [...document.querySelectorAll('[data-testid^="hand-card-"]')].filter((card) => {
      const c = card.querySelector('[data-testid="card-box"]')!.getBoundingClientRect();
      return c.left < w.right && c.right > w.left && c.top < w.bottom && c.bottom > w.top;
    });
    return { shown, under: under.map((card) => card.getAttribute("data-testid")) };
  };
  const called = (page: Page) => page.evaluate(readCalled);

  for (const vp of [{ width: 568, height: 320 }, ...VIEWPORTS]) {
    for (const pile of [undefined, { cards: ["3_clubs"], by: 1 }]) {
      test(`${vp.width}x${vp.height}, ${pile ? "under a play they make way" : "with the pile open they stand over them"}`, async ({ page, baseURL }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await installVirtualClock(page, 7);
        await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats: 2, holding: HOLDING, pile }));
        await stepUntil(page, async () => (await page.getByTestId("your-turn").count()) > 0 && (await called(page)).shown > 0.9, "the turn's words");
        expect((await called(page)).under, "with no card chosen").toEqual([]);
        const chosen = pile ? CHOSEN.slice(1) : CHOSEN;
        for (const id of chosen) await tapped(page, `hand-card-${id}`);
        let seen = 0;
        const frames = await stepFrames<ReturnType<typeof readCalled>>(page, 125, `(${String(readCalled)})()`);
        for (const [i, { shown, under }] of frames.entries()) {
          if (shown < 0.5) continue;
          seen++;
          expect(under, `${i * STEP_MS} ms after the last was chosen`).toEqual([]);
        }
        await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`)).toHaveCount(chosen.length);
        if (!pile) expect(seen, "the words were gone before the cards stood").toBeGreaterThan(10);
        await tapped(page, "btn-gioca");
        await stepUntil(page, async () => (await askedOnTheKey(page)) > 0.9, "why the play was refused");
        expect(await page.getByTestId(REFUSED).count(), "the key alone says it").toBe(0);
        const { rim } = tableLayout({ ...vp, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
        const near = () => seenRects(page).then((drawn) => crowded({ drawn, rim, safe: { x: 0, y: 0, w: vp.width, h: vp.height } }).filter((what) => what.includes("refusal")));
        for (let ms = 0; ms < 600; ms += 100) {
          await step(page, 100);
          const { shown, under } = await called(page);
          expect(shown < 0.5 ? [] : under, `the turn is called over a card, ${ms} ms in`).toEqual([]);
          expect(await near(), `${ms} ms in`).toEqual([]);
        }
      });
    }
  }
});

test.describe("another seat's AFK pass over a live table", () => {
  test("is said under the pile, clear of the top bar and the seat across, with no banner", async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const table = await openOnlineTable(browser, baseURL!, {
      playerCount: 2,
      gameMode: "free_for_all",
      viewport: { width: 844, height: 390 },
    });
    try {
      const { page } = table;
      // The viewer leads once the opening gate lets a card through, so only the other seat, which nobody
      // drives, idles a window into the server's AFK move.
      const tableState = page.locator('[data-testid="game-table"]');
      await expect(async () => {
        // Counted, never read: reading a note that is not there yet waits for one, and the viewer's own window runs out unplayed.
        if ((await page.locator(NOTE, { hasText: OTHER_SEAT_AFK }).count()) > 0) return;
        if (((await tableState.getAttribute(TABLE_STATE)) ?? "").startsWith(YOUR_TURN_PREFIX)) await playAnyLegal(page);
        throw new Error(`no "${OTHER_SEAT_AFK}" note on the table yet`);
      }).toPass({ timeout: 2 * SERVER_AFK_MS + 30_000, intervals: [500] });

      const noteBox = await settledBox(page, NOTE);
      await expect(page.locator(BANNER), "no banner over the table").not.toContainText(OTHER_SEAT_AFK);
      for (const testID of ["game-top-bar", "top-seat"]) {
        const box = await settledBox(page, `[data-testid="${testID}"]`);
        expect(
          noteBox.y,
          `the note (${noteBox.y}…${noteBox.y + noteBox.height}) is not below ${testID} (${box.y}…${box.y + box.height})`
        ).toBeGreaterThanOrEqual(box.y + box.height);
      }
    } finally {
      await table.close();
    }
  });
});
