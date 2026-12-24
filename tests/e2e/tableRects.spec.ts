// tests/e2e/tableRects.spec.ts — the table is drawn where `tableRects` says, on the viewports, safe
// areas and languages the pure property test walks. The pure test cannot see flexbox; this is what
// ties the solver to it.
import { test, expect } from "./fixtures";
import { DEAL_SIZE, exchangeSave, offlineSave, resumeOnVirtualClock } from "./helpers/offlineSeed";
import { skipToExchangePrompt } from "./helpers/exchangePrompt";
import { installVirtualClock, stepUntil } from "./helpers/virtualClock";
import { openOnlineTable } from "./helpers/onlineTable";
import { PHONES } from "./helpers/phones";
import { INSETS } from "../helpers/phoneTable";
import { CORNER_KEYS, misfits, settled } from "./helpers/drawnRects";
import { check, open } from "./helpers/tableRectsCheck";
import { tableRects } from "../../components/tableRects";
import { captureGameState, captureStateById, type CaptureState } from "../../lib/captureStates";
import { createDeck } from "../../lib/game/gameEngine";
import { LOCALE_KEY } from "../../lib/storageKeys";
import type { Locale } from "../../shared/i18n";
import { USERNAME_MAX } from "../../shared/username";
import { gameTable, TABLETS, type DrawnTable } from "../helpers/tableScenes";
import { readHandArrival } from "../../components/table/exchangeModel";

const VIEWPORTS = [...PHONES, ...TABLETS];
const PHONE_INSETS = Object.entries(INSETS);
const LOCALES: readonly Locale[] = ["it", "en", "sq"];
const STATES: readonly CaptureState[] = ["held", "pile-right", "bomb-landed"].map((id) => captureStateById(id)!);

for (const [v, vp] of VIEWPORTS.entries())
  test(`the table is drawn in the solver's rects: ${vp.name}`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const [i, locale] of LOCALES.entries()) {
      const capture = STATES[(i + v) % STATES.length];
      const [inset, insets] = PHONES.some((p) => p.name === vp.name) ? PHONE_INSETS[(i + v) % PHONE_INSETS.length] : PHONE_INSETS[0];
      const save = offlineSave({ seats: capture.playerCount, hand: DEAL_SIZE[capture.playerCount], turn: capture.turn });
      await open(page, baseURL!, { ...save, gameState: captureGameState(capture) }, locale, insets);
      await check(page, `${vp.name}, ${inset}, ${locale}, ${capture.id}`, vp, insets, locale, gameTable(captureGameState(capture)));
    }
  });

const SIXTEEN = PHONES.find((p) => p.name === "iPhone 16 Pro")!;
const SE = PHONES.find((p) => p.name === "iPhone SE")!;
const ISLAND = INSETS["62/21/62"];
/** Every seat one name, so the exchange's pills read words `exchangeScenes` says. */
const EXCHANGE_NAME = "Besnik";
/** A straight of every face on the felt, and the biggest hand a deal gives, beside it. */
const STRAIGHT_13 = ["A_hearts", "2_spades", "3_hearts", "4_spades", "5_hearts", "6_spades", "7_hearts", "8_spades", "9_hearts", "10_spades", "J_hearts", "Q_spades", "K_hearts"];

test.describe("the table at its limits is drawn in the solver's rects", () => {
  for (const vp of [SE, SIXTEEN, TABLETS[1]]) {
    const insets = vp === SIXTEEN ? ISLAND : INSETS["0/0"];
    test(`an exchange: ${vp.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const save = exchangeSave({ seats: 3, hand: DEAL_SIZE[3], winner: 0, loser: 1, names: [EXCHANGE_NAME, EXCHANGE_NAME, EXCHANGE_NAME] });
      await page.clock.install();
      await open(page, baseURL!, save, "it", insets);
      // The winner's hand lifts once the exchange asks.
      await skipToExchangePrompt(page);
      await check(page, `${vp.name}, exchange`, vp, insets, "it", gameTable(save.gameState), EXCHANGE_NAME);
    });

    test(`an exchange's note under the pile: ${vp.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await installVirtualClock(page, 1833);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, "it"]);
      const save = exchangeSave({ seats: 3, hand: DEAL_SIZE[3], winner: 0, loser: 1, names: [EXCHANGE_NAME, EXCHANGE_NAME, EXCHANGE_NAME] });
      await resumeOnVirtualClock(page, baseURL!, save);
      await stepUntil(page, () => page.getByTestId("exchange-pill-note").isVisible(), "the received card resting on the pile", { chunkMs: 100 });
      const phase = save.gameState.exchangePhase;
      if (phase?.kind !== "open") throw new Error("the save opens no exchange");
      const dealt = gameTable(save.gameState);
      const hand = save.gameState.players[0].hand;
      const { withheldIds } = readHandArrival({
        hand,
        announced: { winnerName: EXCHANGE_NAME, loserName: EXCHANGE_NAME, winnerIdx: 0, loserIdx: 1, twoJokers: false, oneWay: false, cardReceived: phase.cardFromLoser },
        stages: { key: "", receive: "rest", give: "waiting", ready: false },
        viewerSeat: 0,
      });
      const resting: DrawnTable = { ...dealt, base: { ...dealt.base, hand: { ...dealt.base.hand, cards: hand.length - withheldIds.length } } };
      await check(page, `${vp.name}, the note under the pile`, vp, INSETS["0/0"], "it", resting, EXCHANGE_NAME, false, { received: phase.cardFromLoser });
    });

    test(`a thirteen-card straight over an eighteen-card hand: ${vp.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const free = createDeck().map((c) => c.id).filter((id) => !STRAIGHT_13.includes(id));
      const save = offlineSave({ seats: 3, holding: [free.slice(0, 18), free.slice(18, 29), free.slice(29, 40)], pile: { cards: STRAIGHT_13, by: 2 } });
      await open(page, baseURL!, save, "sq", insets);
      await check(page, `${vp.name}, pile 13, hand 18`, vp, insets, "sq", gameTable(save.gameState));
    });
  }
});

test.describe("the chip row bounds the turn chip's name", () => {
  for (const vp of [SE, SIXTEEN]) {
    test(`an account's longest name on the move: ${vp.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const insets = vp === SIXTEEN ? ISLAND : INSETS["0/0"];
      const name = "W".repeat(USERNAME_MAX);
      const save = offlineSave({ seats: 3, hand: DEAL_SIZE[3], turn: 1, names: ["Ana", name, name] });
      await open(page, baseURL!, save, "sq", insets);
      await check(page, `${vp.name}, longest name on the move`, vp, insets, "sq", gameTable(save.gameState));
    });
  }
});

const ANA_AND_BESNIKS = ["Ana", "Besnik", "Besnik", "Besnik"];
const STRAIGHT_12 = STRAIGHT_13.slice(0, 12);

test.describe("the side seats and the hand are drawn in the solver's rects, and keep its rules", () => {
  for (const vp of [PHONES[0], PHONES[1], PHONES[3], TABLETS[0]]) {
    for (const [turn, hand] of [[1, "off its turn"], [0, "on its turn"]] as const)
      test(`full seats, hand ${hand}: ${vp.name}`, async ({ page, baseURL }) => {
        test.setTimeout(120_000);
        const insets = INSETS["0/0"];
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const save = offlineSave({ seats: 4, hand: 13, turn, names: ANA_AND_BESNIKS });
        await open(page, baseURL!, save, "en", insets);
        await check(page, `${vp.name}, hand ${hand}`, vp, insets, "en", gameTable(save.gameState), undefined, true);
      });
  }

  for (const vp of TABLETS)
    test(`a twelve-card straight between the side fans: ${vp.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const insets = INSETS["0/0"];
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const free = createDeck().map((c) => c.id).filter((id) => !STRAIGHT_12.includes(id));
      const save = offlineSave({ seats: 4, holding: [0, 10, 20, 30].map((from) => free.slice(from, from + 10)), pile: { cards: STRAIGHT_12, by: 2 }, names: ANA_AND_BESNIKS });
      await open(page, baseURL!, save, "en", insets);
      await check(page, `${vp.name}, pile 12`, vp, insets, "en", gameTable(save.gameState), undefined, true);
    });
});

test("the corner keys are drawn in the solver's rects: online", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const table = await openOnlineTable(browser, baseURL!, { playerCount: 2, gameMode: "free_for_all", viewport: { width: SIXTEEN.width, height: SIXTEEN.height } });
  try {
    const got = await settled(table.page, CORNER_KEYS);
    const solved = tableRects({ width: SIXTEEN.width, height: SIXTEEN.height, insets: INSETS["0/0"], locale: "it", reactions: true, state: { seats: { top: null, left: null, right: null }, hand: { cards: 0, onTurn: false, faceDown: false }, pile: 0, chips: { combo: [], turn: [] } } });
    expect(misfits(got, solved, CORNER_KEYS), "iPhone 16 Pro, online").toEqual([]);
  } finally {
    await table.close();
  }
});

