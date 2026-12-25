// tests/e2e/exchangePickChange.spec.ts — changing the exchange pick before
// confirming.
//
// GameTable holds the pick in one `useState`, so tapping a second giveback
// card has to replace the first rather than add to it — and now that the fan
// itself is the picker (#533), the ordinary play selection is a multi-select
// living on those same cards. Getting the two confused gives away two cards, or
// the wrong one. Only a real re-render, in a real browser, catches it — #328.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { exchangeSave } from "./helpers/offlineSeed";
import { heldAtExchangePrompt } from "./helpers/exchangePrompt";
import { HAND_ZONE, TABLE } from "./helpers/selectors.ts";
import { tap } from "./helpers/press";
import { jumpUntil } from "./helpers/virtualClock";

/** Two cards in the 3–10 giveback range, so both are valid picks. */
const FIVE_SPOKEN = "5 di Cuori";
const NINE_SPOKEN = "9 di Fiori";

/**
 * A round mid-exchange, with the viewer as the winner choosing a giveback —
 * seeded rather than played, the same way tests/e2e/a11yOverlays.spec.ts
 * reaches this phase. `lib/offlineSave.ts` is the app's own restore path, so
 * this arrives at the exchange through the same code an interrupted match does.
 */
const midExchangeSave = () =>
  exchangeSave({
    seats: 2,
    winner: 0,
    loser: 1,
    cardFromLoser: "2_spades",
    holding: [["5_hearts", "9_clubs", "K_spades", "2_spades"], ["J_hearts", "Q_diamonds"]],
  });

/**
 * The exchange, open on the felt. Scoped to the table because that is where the
 * cards are now — there is no second copy of them in a dialog any more.
 */
async function openExchange(page: Page, baseURL: string) {
  await heldAtExchangePrompt(page, baseURL, midExchangeSave());
  return page.locator(TABLE);
}

test("changing the exchange pick before confirming gives the last card chosen", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const table = await openExchange(page, baseURL!);

  // Choose the five...
  await tap(page, table.getByRole("button", { name: FIVE_SPOKEN, exact: true }));
  // ...then change to the nine before confirming.
  await tap(page, table.getByRole("button", { name: NINE_SPOKEN, exact: true }));
  await tap(page, page.getByTestId("btn-gioca"));

  // The prompt has left the felt and the announcement names exactly one card as
  // the winner's leg of the exchange — the last one picked, never the first
  // and never both.
  // A second `role="alert"` exists for the play-sound notification banner
  // this same confirm triggers, so the exchange announcement is picked out
  // by the leg it always states: "Dai ... a <loser>".
  const alert = page.getByRole("alert", { name: /Dai .+ a Luan/ });
  await jumpUntil(page, () => alert.isVisible(), "the announcement");
  const label = (await alert.getAttribute("aria-label")) ?? "";
  expect(label, "the second pick has to be the one announced as given").toContain(
    `Dai ${NINE_SPOKEN} a Luan`
  );
  expect(label, "the first pick must not be announced as given").not.toContain(
    `Dai ${FIVE_SPOKEN} a Luan`
  );

  // Ground truth in the actual hand, once the announcement has cleared itself:
  // the nine left, the five did not. Nothing dismisses it any more — it sits on
  // the felt for a reading beat and goes.
  await jumpUntil(page, () => alert.isHidden(), "the announcement clears itself", 20_000);

  const hand = page.locator(HAND_ZONE);
  // The opening notice hides the hand from the tree until it lifts.
  await jumpUntil(
    page,
    () => hand.getByRole("button", { name: FIVE_SPOKEN, exact: true }).isVisible(),
    "the card not chosen last stays in the winner's hand"
  );
  await expect(
    hand.getByRole("button", { name: NINE_SPOKEN, exact: true }),
    "the card chosen last is the one actually given away"
  ).toHaveCount(0);
});
