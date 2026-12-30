// Deterministic tables on the virtual clock, each put at one known moment, and the moves that drive them.
import type { Browser, Page } from "@playwright/test";
import { legalGioca } from "./bot.ts";
import { offlineSave, resumeOnVirtualClock } from "./offlineSeed";
import { createDeck } from "../../../lib/game/gameEngine";
import type { TraceFrame } from "../../../lib/e2eTrace";
import type { OfflineSave } from "../../../lib/offlineSave";
import { HAND_CARD_BOXES, TABLE_STATE } from "./selectors.ts";

/** The phone every seeded table is measured at. */
export const STAGE = { width: 874, height: 402 };
const DPR = 2;

const SCORES = { player_0: 15, player_1: 11, player_2: 16, player_3: 10 };

const othersBesides = (hand: string[]) => {
  const rest = createDeck().map((c) => c.id).filter((id) => !hand.includes(id));
  return [0, 2, 1].map((s) => rest.filter((_, i) => i % 3 === s));
};

const REST_HAND = ["3_hearts", "5_clubs", "5_diamonds", "6_spades", "7_hearts", "8_spades", "9_clubs", "10_diamonds", "J_hearts", "Q_spades", "K_clubs", "A_diamonds", "2_hearts"];
export const heldTurnTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 0, scores: SCORES, holding: [REST_HAND, ...othersBesides(REST_HAND).map((h) => h.slice(0, 13))] }));

/** A pair of fives in your hand, nines at the next seat on move (the left) and queens at the last, neither inside a straight, which a bot would keep. */
const TRICK_HANDS = [
  ["5_clubs", "5_diamonds", "6_hearts", "6_spades", "7_clubs", "8_diamonds", "10_spades", "J_hearts", "Q_spades", "K_clubs", "A_diamonds", "A_spades", "2_hearts"],
  ["Q_diamonds", "Q_hearts", "3_hearts", "4_clubs", "6_diamonds", "7_hearts", "8_hearts", "9_clubs", "3_diamonds", "J_diamonds", "K_spades", "A_clubs", "2_clubs"],
  ["10_diamonds", "10_hearts", "4_diamonds", "4_spades", "5_hearts", "5_spades", "7_spades", "8_spades", "9_diamonds", "10_clubs", "J_spades", "K_hearts", "2_spades"],
  ["9_hearts", "9_spades", "3_spades", "4_hearts", "6_clubs", "7_diamonds", "8_clubs", "3_clubs", "J_clubs", "Q_clubs", "K_diamonds", "A_hearts", "2_diamonds"],
];
export const pairsTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 0, scores: SCORES, holding: TRICK_HANDS }));

/** Every opponent below its fan cap (top 7, sides 5), so a fan's centre moves with its count; a bot leads. */
const BELOW_CAPS = [TRICK_HANDS[0], TRICK_HANDS[1].slice(0, 4), TRICK_HANDS[2].slice(0, 5), TRICK_HANDS[3].slice(0, 2)];
export const belowCapsTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 1, scores: SCORES, holding: BELOW_CAPS }));

const seatTable = async (page: Page, baseURL: string, save: OfflineSave) => {
  await resumeOnVirtualClock(page, baseURL, save, () =>
    page.evaluate(() => (window as unknown as { murlanTrace: { start(): void } }).murlanTrace.start())
  );
};

/** The table's state sentence, the cards the opponents' badges hold, and the cards on the pile, by id. */
export const tableNow = (page: Page) =>
  page.evaluate((attr) => ({
    said: document.querySelector(`[${attr}]`)?.getAttribute(attr) ?? null,
    held: [...document.querySelectorAll('[data-testid="seat-card-count"]')].reduce((n, b) => n + Number(b.textContent), 0),
    pile: [...document.querySelectorAll('[id^="card-pile:"]')].map((c) => c.id),
    flying: document.querySelectorAll('[data-testid="flying-card"]').length,
  }), TABLE_STATE);

export const pass = (page: Page) => page.evaluate(() => (globalThis as unknown as { murlanPass: () => void }).murlanPass());

export const botMove = (page: Page) => page.evaluate(() => (globalThis as unknown as { murlanBotMove: () => void }).murlanBotMove());

export const playLowest = (cards: number) => async (page: Page) => {
  const hand = page.locator(HAND_CARD_BOXES);
  for (let i = 0; i < cards; i++) await hand.nth(i).click({ force: true, position: { x: 16, y: 30 } });
  await legalGioca(page).click({ force: true, timeout: 10_000 });
};

export const sideContext = (browser: Browser, baseURL?: string) =>
  browser.newContext({ viewport: STAGE, deviceScaleFactor: DPR, locale: "it-IT", baseURL });

/** The frames traced from index `from` on: the trace grows every step, and carrying all of it out each time is quadratic. */
export const recorded = (page: Page, from = 0) =>
  page.evaluate((from) => (window as unknown as { murlanTrace: { frames: TraceFrame[] } }).murlanTrace.frames.slice(from), from);
