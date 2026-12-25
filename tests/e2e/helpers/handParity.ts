// tests/e2e/handParity*.spec.ts — the viewer's own hand, at the sizes the game
// actually deals and on the handsets it actually runs on.
//
// Every other visual check in this suite runs at Playwright's Desktop Chrome
// default, 1280x720. A landscape phone is 874x402, and the hand behaves
// differently there: it is the one part of the table whose width is solved
// against the screen rather than fixed, so the desktop viewport exercises a
// branch no player ever reaches. A hand that reached past its share, right-
// aligned itself and scrolled shipped for weeks against a green suite because
// nothing here was ever narrow enough to produce it.
//
// The numbers come from the design prototype, measured at the same viewport:
// the hand centres on the play area (the box between the rail and the right
// safe inset, not the raw screen), spans about 0.56 of the screen whatever it
// holds, and runs off the bottom edge — the crop is what buys the table its
// height and takes the upside-down index at the card's foot out of the picture.
import { test, expect } from "../fixtures";
import { DEAL_SIZE, offlineSave, resumeOnVirtualClock } from "./offlineSeed";
import { PHONES, type Phone } from "./phones";
import { HAND_ZONE, TABLE } from "./selectors";
import { atRest } from "./settle";
import { installVirtualClock, waitOnHeldClock } from "./virtualClock";
import { HAND_NEAR_RATIO } from "../../../components/cardFaceModel";

const HAND = `${TABLE} ${HAND_ZONE}`;

const SEATS = [2, 3, 4] as const;

/**
 * The hand is a different size depending on whose turn it is (#344), and every
 * budget below has to hold in both. Seat 1 is a bot, so seeding it puts the
 * table off the viewer's turn — held there, or the bot moves before the deal
 * has even finished landing.
 */
const TURNS = [
  { what: "on turn", seat: 0, hold: false },
  { what: "off turn", seat: 1, hold: true },
] as const;

/**
 * The share of the screen the hand may take up. The header's 0.56 is what the
 * row aims at; this is the hard edge, and it has to clear the near hand as
 * well as the far one.
 *
 * Measured on what the player can see. A full deal on a small phone compresses
 * onto the finger floor, overflows its share and scrolls — and every card of
 * that row still has a rect, most of them outside the window the ScrollView
 * clips to. Reading the row's own extent there measures the content, not the
 * hand, and calls a 63%-wide hand 92%.
 */
const MAX_SPAN_SHARE = 0.7;

/** How far the hand's own centre may sit from the middle of the screen. */
const CENTRE_TOLERANCE = 45;

interface HandGeometry {
  cards: number;
  /** The widest card box drawn — the hand's own size, whoever is on move. */
  cardW: number;
  /** What the player can see of the row: its window when it scrolls, else itself. */
  visibleW: number;
  left: number;
  right: number;
  centre: number;
  screenCentre: number;
  top: number;
  /** How far the lowest card falls past the bottom edge. */
  crop: number;
  offscreen: number;
  docScrollW: number;
}

/**
 * The hand's laid-out box. Found by shape rather than by a testid: a hand card
 * is the only control that is card-tall and sits in the bottom half, and
 * reading the DOM the way this does is the point — a testid would still be
 * attached to a card that had been laid out off the screen.
 */
async function handGeometry(page: import("@playwright/test").Page): Promise<HandGeometry> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const boxes = [...document.querySelectorAll("*")].map((el) => ({
      el,
      r: el.getBoundingClientRect(),
    }));
    // A card is taller than it is wide; PASSA and GIOCA are square keys of
    // very nearly the same height, and on the shortest phone the two heights
    // are three points apart — the shape is what separates them, not the size.
    const cards = boxes.filter(
      ({ el, r }) =>
        el.getAttribute("role") === "button" &&
        r.top > vh * 0.5 &&
        r.height > vh * 0.15 &&
        r.height < vh * 0.45 &&
        r.width < r.height * 0.85
    );
    const rects = cards.map((c) => c.r);
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    // The nearest ancestor that clips the row horizontally, if the hand had to
    // fall back to scrolling. Its own width is all of the hand there is to see.
    let seen = right - left;
    for (let p = cards[0]?.el.parentElement; p; p = p.parentElement) {
      // The row's own scroll window, not merely the first ancestor that clips
      // anything: the page root clips too, and taking its width back would
      // call every hand full-screen.
      if (getComputedStyle(p).overflowX !== "visible" && p.clientWidth < seen) {
        seen = p.clientWidth;
        break;
      }
    }
    return {
      cards: cards.length,
      cardW: Math.max(...rects.map((r) => r.width)),
      visibleW: seen,
      left,
      right,
      centre: (left + right) / 2,
      screenCentre: vw / 2,
      top: Math.min(...rects.map((r) => r.top)),
      crop: Math.max(...rects.map((r) => r.bottom)) - vh,
      offscreen: boxes.filter(({ r }) => r.width > 8 && (r.left >= vw || r.right <= 0)).length,
      docScrollW: document.documentElement.scrollWidth,
    };
  });
}

/** The hand of a `seats` table seat `turn` is on, past the deal: every card flies in from the middle of the table, so until the stagger has run the row is a pack rather than a hand. */
async function handAt(page: import("@playwright/test").Page, baseURL: string, phone: Phone, seats: (typeof SEATS)[number], turn: (typeof TURNS)[number]): Promise<HandGeometry> {
  await page.setViewportSize({ width: phone.width, height: phone.height });
  await resumeOnVirtualClock(page, baseURL, offlineSave({ seats, hand: DEAL_SIZE[seats], turn: turn.seat }), undefined, { holdTurn: turn.hold });
  await atRest(page, HAND);
  return handGeometry(page);
}

/** Every seating and turn on `phones`, one test a phone, whose tables share one page so only the first pays for the bundle; split across two spec files so neither sets a shard's length. */
export function handTests(phones: readonly Phone[]): void {
  for (const phone of phones) {
    test(`${phone.name}, every seating, on turn and off it`, async ({ page, baseURL }) => {
      test.setTimeout(90_000);
      await installVirtualClock(page, 344);
      waitOnHeldClock(page);
      for (const seats of SEATS) {
        const dealt = DEAL_SIZE[seats];
        for (const turn of TURNS) {
          const at = `${phone.name}, ${seats} seats, ${dealt} cards, ${turn.what}`;
          const hand = await handAt(page, baseURL!, phone, seats, turn);

          expect.soft(hand.cards, `${at}: every dealt card is laid out`).toBe(dealt);

          // Centred on the play area. The rail eats the left edge, so the exact
          // middle is a few points right of the screen's — the tolerance is that
          // offset, not slack.
          expect.soft(
            Math.abs(hand.centre - hand.screenCentre),
            `${at}: hand centred at ${hand.centre.toFixed(1)}, screen centre ${hand.screenCentre}`
          ).toBeLessThan(CENTRE_TOLERANCE);

          // A share of the screen, never all of it. The hand comes closer on
          // the viewer's turn and the fan opens with it, so this is the budget
          // that move is spending.
          const span = hand.visibleW / phone.width;
          expect.soft(span, `${at}: the hand spans ${(span * 100).toFixed(1)}% of the screen`).toBeLessThan(MAX_SPAN_SHARE);

          // Cropped by the bottom edge, and not by so much that the rank goes
          // with it. A hand that sits entirely on screen is one the table has
          // given its own height away to.
          expect.soft(hand.crop, `${at}: the hand runs past the bottom edge`).toBeGreaterThan(4);
          expect.soft(hand.top, `${at}: the hand stays in the bottom third`).toBeGreaterThan(phone.height * 0.5);

          // Nothing laid out past either edge, and the page itself does not
          // scroll — a table wider than the window is one a tap can slide away.
          expect.soft(hand.offscreen, `${at}: nothing is laid out off the screen`).toBe(0);
          expect.soft(hand.docScrollW, `${at}: the document does not scroll sideways`).toBe(phone.width);
        }
      }
    });
  }
}

export function nearerOnOwnTurnTest(): void {
  // The point of the two states, and the one thing the budgets above cannot
  // say: the hand is actually nearer on the viewer's own turn. Measured on the
  // card rather than on the row, so a fan that happened to lay out differently
  // cannot be mistaken for the hand coming closer.
  test("the hand comes closer when the turn is the viewer's own", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await installVirtualClock(page, 344);
    waitOnHeldClock(page);
    const [onTurn, offTurn] = TURNS;
    const away = await handAt(page, baseURL!, PHONES[2], 4, offTurn);
    const near = await handAt(page, baseURL!, PHONES[2], 4, onTurn);

    const grew = near.cardW / away.cardW;
    expect(
      grew,
      `a hand card is ${away.cardW.toFixed(1)}px off turn and ${near.cardW.toFixed(1)}px on it ` +
        `— ${((grew - 1) * 100).toFixed(1)}% nearer, not the ` +
        `${((HAND_NEAR_RATIO - 1) * 100).toFixed(1)}% components/cardFaceModel.ts asks for`
    ).toBeCloseTo(HAND_NEAR_RATIO, 2);
  });
}
