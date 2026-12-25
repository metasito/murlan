// Deterministic tables on the virtual clock, each put at one known moment, and the moves that drive them.
import type { Browser, Locator, Page } from "@playwright/test";
import { legalGioca } from "./bot.ts";
import { cards, offlineSave, resumeOnVirtualClock } from "./offlineSeed";
import { buildCombination, createDeck } from "../../../lib/game/gameEngine";
import type { TraceFrame } from "../../../lib/e2eTrace";
import type { OfflineSave } from "../../../lib/offlineSave";
import { HAND_CARD_BOXES, TABLE_STATE } from "./selectors.ts";
import { E2E_MATCH_RATING_KEY } from "../../../lib/storageKeys.ts";
import { skiaOnSoftware } from "./tableTrace";
import { installVirtualClock, stepUntil } from "./virtualClock";

/** The phone every seeded table is measured at. */
export const STAGE = { width: 874, height: 402 };
const DPR = 2;
const SEED = 1255;

const SCORES = { player_0: 15, player_1: 11, player_2: 16, player_3: 10 };

const othersBesides = (hand: string[]) => {
  const rest = createDeck().map((c) => c.id).filter((id) => !hand.includes(id));
  return [0, 2, 1].map((s) => rest.filter((_, i) => i % 3 === s));
};

const REST_HAND = ["3_hearts", "5_clubs", "5_diamonds", "6_spades", "7_hearts", "8_spades", "9_clubs", "10_diamonds", "J_hearts", "Q_spades", "K_clubs", "A_diamonds", "2_hearts"];
export const heldTurnTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 0, scores: SCORES, holding: [REST_HAND, ...othersBesides(REST_HAND).map((h) => h.slice(0, 13))] }));

/** A pair of fives in your hand, nines at the next seat on move (the left) and queens at the last. */
const TRICK_HANDS = [
  ["5_clubs", "5_diamonds", "6_hearts", "6_spades", "7_clubs", "8_diamonds", "10_spades", "J_hearts", "Q_spades", "K_clubs", "A_diamonds", "A_spades", "2_hearts"],
  ["Q_diamonds", "Q_hearts", "3_hearts", "4_clubs", "6_diamonds", "7_hearts", "8_hearts", "9_clubs", "10_hearts", "J_diamonds", "K_spades", "A_clubs", "2_clubs"],
  ["3_clubs", "3_diamonds", "4_diamonds", "4_spades", "5_hearts", "5_spades", "7_spades", "8_spades", "9_diamonds", "10_clubs", "J_spades", "K_hearts", "2_spades"],
  ["9_hearts", "9_spades", "3_spades", "4_hearts", "6_clubs", "7_diamonds", "8_clubs", "10_diamonds", "J_clubs", "Q_clubs", "K_diamonds", "A_hearts", "2_diamonds"],
];
export const pairsTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 0, scores: SCORES, holding: TRICK_HANDS }));

/** Every opponent below its fan cap (top 7, sides 5), so a fan's centre moves with its count; a bot leads. */
const BELOW_CAPS = [TRICK_HANDS[0], TRICK_HANDS[1].slice(0, 4), TRICK_HANDS[2].slice(0, 5), TRICK_HANDS[3].slice(0, 2)];
export const belowCapsTable = (page: Page, baseURL: string) =>
  seatTable(page, baseURL, offlineSave({ seats: 4, turn: 1, scores: SCORES, holding: BELOW_CAPS }));

/** The bots by name: luan right, besnik across, gent left. */
const SEAT = { you: 0, luan: 1, besnik: 2, gent: 3 } as const;
const scoresBy = (s: Record<keyof typeof SEAT, number>) =>
  Object.fromEntries(Object.entries(SEAT).map(([k, seat]) => [`player_${seat}`, s[k as keyof typeof SEAT]]));
/** The seats already out, in their order; a seat's badge reads its `finishPosition`, not `finishingOrder`. */
const outInOrder = (save: OfflineSave, ...seats: number[]) => {
  seats.forEach((seat, i) => Object.assign(save.gameState.players[seat], { finishPosition: i + 1 }));
  Object.assign(save.gameState, { finishingOrder: seats.map((seat) => `player_${seat}`) });
};

/** One move from a match you win: you and besnik out, luan on move with his last card, the 2c, over gent's 9h. */
export const matchWonTable = (page: Page, baseURL: string) => {
  const save = offlineSave({ seats: 4, turn: SEAT.luan, scores: scoresBy({ you: 19, besnik: 17, luan: 14, gent: 13 }), holding: [
    [], ["2_clubs"], [], ["3_clubs", "4_diamonds", "5_spades", "6_hearts"],
  ] });
  outInOrder(save, SEAT.you, SEAT.besnik);
  return pileTable(page, baseURL, save, ["9_hearts"], SEAT.gent);
};

/** One move from a match you lose: besnik and luan out, your last card the Ks, over gent's Jh. */
export const matchLostTable = (page: Page, baseURL: string) => {
  const save = offlineSave({ seats: 4, turn: SEAT.you, scores: scoresBy({ you: 19, besnik: 19, luan: 14, gent: 13 }), holding: [
    ["K_spades"], [], [], ["3_clubs", "4_diamonds", "5_spades"],
  ] });
  outInOrder(save, SEAT.besnik, SEAT.luan);
  return pileTable(page, baseURL, save, ["J_hearts"], SEAT.gent);
};

/** `matchLostTable` where the match is rated: the board's tallest stack, with the provisional line. */
export const matchLostRatedTable = async (page: Page, baseURL: string) => {
  await page.addInitScript(
    ([key, rating]) => window.localStorage.setItem(key, rating),
    [E2E_MATCH_RATING_KEY, JSON.stringify({ delta: -14, rating: 1186, provisionalLeft: 12 })] as const
  );
  await matchLostTable(page, baseURL);
};

/** One move from a round you win: you and gent out, besnik on move with his last card, the Kd, over luan's 8c. */
export const roundWonTable = (page: Page, baseURL: string) => {
  const save = offlineSave({ seats: 4, turn: SEAT.besnik, scores: scoresBy({ you: 15, besnik: 16, luan: 11, gent: 10 }), holding: [
    [], ["3_clubs", "4_diamonds", "5_spades", "6_hearts", "9_spades"], ["K_diamonds"], [],
  ] });
  outInOrder(save, SEAT.you, SEAT.gent);
  return pileTable(page, baseURL, save, ["8_clubs"], SEAT.luan);
};

/** One move from a round you lose: luan and besnik out, gent on move with his last card, the Ac, over your 7c. */
export const roundLostTable = (page: Page, baseURL: string) => {
  const save = offlineSave({ seats: 4, turn: SEAT.gent, scores: scoresBy({ you: 18, besnik: 17, luan: 11, gent: 12 }), holding: [
    ["4_diamonds", "8_diamonds", "10_hearts", "Q_diamonds"], [], [], ["A_clubs"],
  ] });
  outInOrder(save, SEAT.luan, SEAT.besnik);
  return pileTable(page, baseURL, save, ["7_clubs"], SEAT.you);
};

const pileTable = async (page: Page, baseURL: string, save: OfflineSave, pile: string[], by: number) => {
  Object.assign(save.gameState, { lastPlayedCombination: buildCombination(cards(pile)), lastPlayedBy: by });
  await seatTable(page, baseURL, save);
  await stepUntil(
    page,
    () =>
      page.evaluate(
        (n) =>
          document.querySelectorAll('[data-testid="pile-area"] [data-testid="pile-card"]').length === n &&
          document.querySelector('[data-testid="flying-cards"]') === null,
        pile.length
      ),
    "the restored pile at rest"
  );
};

const seatTable = async (page: Page, baseURL: string, save: OfflineSave) => {
  await skiaOnSoftware(page);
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

export const playLowest = (cards: number, play: (page: Page) => Locator = legalGioca) => async (page: Page) => {
  const hand = page.locator(HAND_CARD_BOXES);
  for (let i = 0; i < cards; i++) await hand.nth(i).click({ force: true, position: { x: 16, y: 30 } });
  await play(page).click({ force: true, timeout: 10_000 });
};

export const sideContext = (browser: Browser, baseURL?: string) =>
  browser.newContext({ viewport: STAGE, deviceScaleFactor: DPR, locale: "it-IT", baseURL });

export async function newSidePage(browser: Browser, baseURL?: string): Promise<Page> {
  const page = await (await sideContext(browser, baseURL)).newPage();
  await installVirtualClock(page, SEED);
  return page;
}

/** The frames traced from index `from` on: the trace grows every step, and carrying all of it out each time is quadratic. */
export const recorded = (page: Page, from = 0) =>
  page.evaluate((from) => (window as unknown as { murlanTrace: { frames: TraceFrame[] } }).murlanTrace.frames.slice(from), from);
